/**
 * Export the PUBLIC catalog fields needed for book profiles, one JSON line per
 * active storefront book. Fixed SELECT statements only, over catalog tables
 * only: no reader, account, order or event data is ever read.
 *
 *   Production (protected workflow):
 *     CF_ACCOUNT_ID, COVE_PRODUCTION_D1_ID, COVE_CF_PRODUCTION_AUDIT_READ_TOKEN
 *     node scripts/recommendations/export-book-catalog.mjs --out books.jsonl
 *   Local fixture:
 *     node scripts/recommendations/export-book-catalog.mjs --local <root> --out books.jsonl
 *
 * Production reads are paged by primary key and paced: the primary database
 * also serves readers, and a burst of heavy queries can overload it.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

const PAGE = 400;
const PAUSE_MS = 1200;
const CATALOG_TABLES = new Set([
  "products",
  "editions",
  "works",
  "gutenberg_source_cache",
  "literary_profiles",
  "edition_contributors",
  "edition_taxonomy_nodes",
  "storefront_taxonomy_nodes",
  "series_memberships",
  "edition_subjects",
  "subjects",
]);
const ACTIVE = "p.storefront_status='active' AND p.source_name<>'upload'";
export const STATEMENTS = {
  page: `SELECT p.id,p.source_external_id ext,e.work_id,COALESCE(NULLIF(w.title,''),e.title) title,e.description,e.language,COALESCE(w.original_publication_date,e.publication_date) pub_date,c.authors_json,c.subjects_json,c.bookshelves_json,COALESCE(c.download_count,0) downloads,json_extract(lp.reading_time_json,'$.method') rt_method,json_extract(lp.reading_time_json,'$.estimatedMinutes') rt_minutes FROM products p JOIN editions e ON e.id=p.edition_id LEFT JOIN works w ON w.id=e.work_id LEFT JOIN gutenberg_source_cache c ON c.id=p.source_external_id LEFT JOIN literary_profiles lp ON lp.product_id=p.id WHERE ${ACTIVE} AND p.id>? ORDER BY p.id LIMIT ${PAGE}`,
  authors: `SELECT p.id,json_group_array(ec.contributor_id) ids FROM products p JOIN edition_contributors ec ON ec.edition_id=p.edition_id AND ec.role='author' WHERE ${ACTIVE} AND p.id>? AND p.id<=? GROUP BY p.id`,
  taxonomy: `SELECT p.id,json_group_array(n.path) paths FROM products p JOIN edition_taxonomy_nodes et ON et.edition_id=p.edition_id JOIN storefront_taxonomy_nodes n ON n.id=et.taxonomy_node_id AND n.visible=1 WHERE ${ACTIVE} AND p.id>? AND p.id<=? GROUP BY p.id`,
  series: `SELECT p.id,json_group_array(sm.series_id) ids FROM products p JOIN series_memberships sm ON sm.edition_id=p.edition_id WHERE ${ACTIVE} AND p.id>? AND p.id<=? GROUP BY p.id`,
  subjects: `SELECT p.id,json_group_array(s.name) names FROM products p JOIN edition_subjects es ON es.edition_id=p.edition_id JOIN subjects s ON s.id=es.subject_id WHERE ${ACTIVE} AND p.id>? AND p.id<=? GROUP BY p.id`,
};
for (const sql of Object.values(STATEMENTS)) {
  assert.match(sql, /^SELECT\s/);
  assert.doesNotMatch(sql, /;|\b(INSERT|UPDATE|DELETE|REPLACE|DROP|ALTER|CREATE|ATTACH|PRAGMA)\b/i);
  for (const [, table] of sql.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gi))
    assert.ok(CATALOG_TABLES.has(table), "catalog tables only: " + table);
}

const parse = (value, fallback) => {
  try {
    const v = JSON.parse(value ?? "");
    return v ?? fallback;
  } catch {
    return fallback;
  }
};

export function restQuery({ account, database, token, fetcher = fetch, pauseMs = PAUSE_MS }) {
  assert.match(account, /^[a-f0-9]{32}$/);
  assert.match(database, /^[a-f0-9-]{36}$/);
  assert.ok(token && token.length >= 20, "read token required");
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${database}/query`;
  let last = 0;
  return async (sql, params) => {
    assert.ok(Object.values(STATEMENTS).includes(sql), "fixed statements only");
    for (let attempt = 0; ; attempt++) {
      const wait = last + pauseMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      last = Date.now();
      const response = await fetcher(url, {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ sql, params: params.map(String) }),
        signal: AbortSignal.timeout(60_000),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.success) return body.result[0].results;
      const overloaded =
        response.status === 429 ||
        response.status >= 500 ||
        (body.errors || []).some((e) => e.code === 7429);
      if (!overloaded || attempt >= 6)
        throw Error(
          `catalog export query failed: HTTP ${response.status} ${JSON.stringify(body.errors || [])}`,
        );
      await new Promise((r) => setTimeout(r, Math.min(60_000, 2000 * 2 ** attempt)));
    }
  };
}

async function moodModel() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cove-mood-"));
  await build({
    entryPoints: ["src/features/fore/vibe/arc.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: dir,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
    loader: { ".json": "json" },
  });
  await build({
    entryPoints: ["src/features/fore/vibe/model.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: dir,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const arc = await import(path.join(dir, "arc.mjs"));
  const model = await import(path.join(dir, "model.mjs"));
  const m = arc.vibeModel();
  return (subjects, shelves, description) =>
    model.predictPrior(m, model.headingTerms(subjects, shelves), description || "");
}

export async function exportCatalog(query, out, { maxBooks = Infinity, log = () => {} } = {}) {
  const mood = await moodModel();
  const stream = fs.createWriteStream(out);
  let after = "",
    total = 0;
  for (;;) {
    const rows = await query(STATEMENTS.page, [after]);
    if (!rows.length) break;
    const to = String(rows.at(-1).id);
    const side = {};
    for (const key of ["authors", "taxonomy", "series", "subjects"]) {
      side[key] = new Map();
      for (const r of await query(STATEMENTS[key], [after, to]))
        side[key].set(String(r.id), parse(r.ids ?? r.paths ?? r.names, []));
    }
    for (const r of rows) {
      const id = String(r.id);
      const cacheSubjects = parse(r.subjects_json, []);
      const subjects = cacheSubjects.length ? cacheSubjects : side.subjects.get(id) || [];
      const shelves = parse(r.bookshelves_json, []);
      const authors = parse(r.authors_json, []);
      const book = {
        id,
        ext: String(r.ext ?? ""),
        work: String(r.work_id ?? ""),
        title: String(r.title ?? ""),
        description: String(r.description ?? "").slice(0, 4000),
        language: String(r.language ?? ""),
        date: r.pub_date ? String(r.pub_date) : null,
        authors: authors
          .filter((a) => a && typeof a.name === "string")
          .slice(0, 6)
          .map((a) => ({ name: a.name, birth: a.birth_year ?? null, death: a.death_year ?? null })),
        authorIds: side.authors.get(id) || [],
        series: side.series.get(id) || [],
        subjects: subjects.filter((s) => typeof s === "string").slice(0, 40),
        shelves: shelves.filter((s) => typeof s === "string").slice(0, 20),
        taxonomy: side.taxonomy.get(id) || [],
        downloads: Number(r.downloads || 0),
        minutes: ["epub_text", "publisher_word_count", "publisher_page_estimate"].includes(
          r.rt_method,
        )
          ? Number(r.rt_minutes) || null
          : null,
        mood: mood(subjects, shelves, String(r.description ?? "")),
      };
      stream.write(JSON.stringify(book) + "\n");
      if (++total >= maxBooks) break;
    }
    log(`exported ${total} books (through ${to})`);
    if (total >= maxBooks || rows.length < PAGE) break;
    after = to;
  }
  await new Promise((resolve, reject) => stream.end((e) => (e ? reject(e) : resolve())));
  return total;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const arg = (name) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : undefined;
  };
  const out = arg("--out") || "books.jsonl";
  let query;
  if (arg("--local")) {
    const { localBindings } = await import("../local-api.mjs");
    const db = localBindings(arg("--local")).DB;
    query = async (sql, params) =>
      (
        await db
          .prepare(sql)
          .bind(...params)
          .all()
      ).results;
  } else
    query = restQuery({
      account: process.env.CF_ACCOUNT_ID,
      database: process.env.COVE_PRODUCTION_D1_ID,
      token: process.env.COVE_CF_PRODUCTION_AUDIT_READ_TOKEN,
    });
  const total = await exportCatalog(query, out, {
    maxBooks: Number(arg("--max") || Infinity),
    log: (line) => console.log(line),
  });
  console.log(`Catalog export: ${total} books -> ${out}`);
}
