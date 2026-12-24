// Production-scale guard for recommendation reads. The fixture catalog is tiny,
// so slow queries look fast in tests; query *plans* do not depend on size.
// Every statement the engine runs for the public routes is explained with the
// same parameters, and any full scan of a catalog-sized table fails the check.
// (A full scan of the 82k-book catalog read ~330k D1 rows per request.)
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";

// Tables that grow with the catalog or with readers.
const LARGE = new Set([
  "products",
  "editions",
  "works",
  "catalog_search_documents",
  "retail_product_availability",
  "retail_product_availability_rows",
  "rights_grants",
  "rights_grant_territories",
  "recommendation_book_features",
  "recommendation_book_profiles",
  "recommendation_book_signals",
  "recommendation_impressions",
  "recommendation_requests",
  "recommendation_events",
  "recommendation_item_neighbors",
  "literary_profiles",
  "gutenberg_source_cache",
  "edition_contributors",
  "edition_subjects",
  "edition_taxonomy_nodes",
  "series_memberships",
  "reading_states",
]);

/** Map each alias in a statement to its table, so "SCAN p" resolves to products. */
function aliases(sql) {
  const out = new Map();
  for (const m of sql.matchAll(
    /\b(?:FROM|JOIN)\s+([a-z_][a-z0-9_]*)(?:\s+(?:AS\s+)?([a-z_][a-z0-9_]*))?/gi,
  )) {
    const table = m[1].toLowerCase();
    out.set(table, table);
    const alias = (m[2] || "").toLowerCase();
    if (
      alias &&
      !/^(on|where|join|left|inner|cross|group|order|limit|using|natural|as|set|values)$/.test(
        alias,
      )
    )
      out.set(alias, table);
  }
  return out;
}

export function fullScans(sql, planRows, viewNames = new Set()) {
  const names = aliases(sql);
  const scans = [];
  for (const row of planRows) {
    const detail = String(row.detail);
    // A view built in full (DISTINCT/GROUP BY views cannot be filtered first),
    // or a temporary index SQLite builds to search one: both read everything.
    const built = detail.match(/^(?:CO-ROUTINE|MATERIALIZE) ([a-z_][a-z0-9_]*)$/i);
    if (built && viewNames.has(built[1].toLowerCase())) {
      scans.push(`view ${built[1]} built in full: ${detail}`);
      continue;
    }
    if (/AUTOMATIC (?:PARTIAL )?(?:COVERING )?INDEX/i.test(detail)) {
      scans.push(`temporary index: ${detail}`);
      continue;
    }
    const m = detail.match(/^SCAN (?:TABLE )?([a-z_][a-z0-9_]*)(?: AS ([a-z_][a-z0-9_]*))?(.*)$/i);
    if (!m) continue;
    if (/USING (?:COVERING )?INDEX|VIRTUAL TABLE|USING INTEGER PRIMARY KEY/i.test(m[3])) continue;
    const table = names.get((m[2] || m[1]).toLowerCase()) || m[1].toLowerCase();
    if (LARGE.has(table)) scans.push(`${table}: ${detail}`);
  }
  return scans;
}

/** Views hide their tables from the statement text: explain with their SQL too. */
function withViews(sql, views, depth = 0) {
  let text = sql;
  for (const [name, body] of views)
    if (depth < 3 && new RegExp(`\\b${name}\\b`, "i").test(sql))
      text += "\n" + withViews(body, views, depth + 1);
  return text;
}

function recordingEnv(env, raw) {
  const seen = new Map();
  let trips = 0,
    batching = false;
  const wrap = (statement, sql, values) => ({
    bind: (...v) => wrap(statement.bind(...v), sql, v),
    first: (...a) => (note(sql, values), statement.first(...a)),
    all: (...a) => (note(sql, values), statement.all(...a)),
    run: (...a) => (note(sql, values), statement.run(...a)),
  });
  const note = (sql, values) => {
    if (!batching) trips++;
    if (/^\s*(SELECT|WITH)\b/i.test(sql) && !seen.has(sql)) seen.set(sql, values);
  };
  return {
    env: {
      ...env,
      DB: {
        ...env.DB,
        prepare: (sql) => wrap(env.DB.prepare(sql), sql, []),
        batch: async (statements) => {
          trips++;
          batching = true;
          try {
            return await env.DB.batch(statements);
          } finally {
            batching = false;
          }
        },
      },
    },
    explain() {
      const problems = [];
      const views = raw
        .prepare("SELECT name,sql FROM sqlite_master WHERE type='view'")
        .all()
        .map((v) => [String(v.name), String(v.sql)]);
      for (const [sql, values] of seen) {
        const plan = raw.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values);
        const scans = fullScans(
          withViews(sql, views),
          plan,
          new Set(views.map(([name]) => name.toLowerCase())),
        );
        if (scans.length)
          problems.push(`${scans.join("; ")}\n    ${sql.replace(/\s+/g, " ").slice(0, 260)}`);
      }
      return { statements: seen.size, problems, sql: [...seen.keys()], trips };
    },
  };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-rec-plans-"));
try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: ["src/features/fore/recommendations.server.ts", "src/features/fore/api.server.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    outExtension: { ".js": ".mjs" },
    logLevel: "silent",
  });
  const server = await import(path.join(root, "recommendations.server.mjs"));
  const api = await import(path.join(root, "api.server.mjs"));
  const base = localBindings(root);
  await api.handleCoveApi(new Request("https://cove.test/api/fore/catalog"), base);
  const { DatabaseSync } = await import("node:sqlite");
  const raw = new DatabaseSync(path.join(root, ".sites-runtime", "fore.sqlite"));

  // Unit check of the detector itself.
  assert.deepEqual(
    fullScans("SELECT p.id FROM products p JOIN editions e ON e.id=p.edition_id", [
      { detail: "SCAN p" },
      { detail: "SEARCH e USING INTEGER PRIMARY KEY (rowid=?)" },
    ]),
    ["products: SCAN p"],
  );
  assert.deepEqual(
    fullScans("SELECT 1 FROM json_each(?) j", [{ detail: "SCAN j VIRTUAL TABLE INDEX 0:" }]),
    [],
  );
  assert.equal(
    fullScans("SELECT 1 FROM v", [{ detail: "CO-ROUTINE v" }], new Set(["v"])).length,
    1,
    "a view built in full is flagged",
  );

  const anchor = String(
    raw
      .prepare("SELECT id FROM products WHERE storefront_status='active' ORDER BY id LIMIT 1")
      .get().id,
  );
  // Production's large markets (over 1,000 grants) take the ranked-walk branch;
  // the fixture is small, so add inert grant rows to exercise it.
  raw.exec("PRAGMA foreign_keys=OFF");
  const fakeGrant = raw.prepare(
    "INSERT INTO rights_grant_territories(grant_id,territory_code,snapshotted_at) VALUES(?,'US','2026-01-01T00:00:00Z')",
  );
  for (let i = 0; i < 1001; i++) fakeGrant.run(`plan-guard-${i}`);
  // Literary features on the anchor and a few books, so feature retrieval runs.
  const feature = raw.prepare(
    "INSERT OR REPLACE INTO recommendation_book_features(product_id,dimension,feature,confidence,revision) VALUES(?,?,?,?,1)",
  );
  for (const row of raw
    .prepare("SELECT id FROM products WHERE storefront_status='active' ORDER BY id LIMIT 8")
    .all())
    for (const [dimension, name] of [
      ["moods", "dark"],
      ["themes", "obsession"],
    ])
      feature.run(String(row.id), dimension, name, 0.8);
  const reader = "plan-reader";
  raw
    .prepare(
      "INSERT INTO reading_states(user_id,product_id,external_book_id,status,progress,in_library,updated_at) VALUES(?,?,?,'reading',0.4,1,?)",
    )
    .run(reader, anchor, "1", new Date().toISOString());

  const routes = {
    "home (visitor)": (env) =>
      server.homeRecommendations(env, {
        userId: null,
        visitorId: crypto.randomUUID(),
        territory: "US",
        limit: 12,
      }),
    "home (reader)": (env) =>
      server.homeRecommendations(env, {
        userId: reader,
        visitorId: crypto.randomUUID(),
        territory: "US",
        limit: 12,
      }),
    discover: (env) =>
      server.literaryDiscovery(
        env,
        { userId: null, visitorId: crypto.randomUUID(), territory: "US" },
        { query: "a dark gothic horror or mystery novel I can finish in 3 hours", limit: 12 },
      ),
    "book page": (env) =>
      server.bookRecommendations(env, {
        userId: null,
        visitorId: crypto.randomUUID(),
        territory: "US",
        anchorProductId: anchor,
        limit: 10,
      }),
  };
  // Independent reads are started together and merged (withRequestReads), so
  // a book page needs few round trips; production adds only longer loops.
  const TRIP_BUDGET = { "home (visitor)": 18, "home (reader)": 45, discover: 10, "book page": 15 };
  const tripReport = [];
  const failures = [];
  let total = 0,
    walked = false,
    genreWalked = false;
  for (const [name, run] of Object.entries(routes)) {
    const rec = recordingEnv(base, raw);
    await run(rec.env);
    const { statements, problems, sql, trips } = rec.explain();
    // Each database round trip costs ~60 ms in production; loops over
    // candidates or rails must batch or memoize instead.
    if (trips > TRIP_BUDGET[name])
      failures.push(`[${name}] ${trips} database round trips (budget ${TRIP_BUDGET[name]})`);
    tripReport.push(`${name} ${trips}`);
    if (sql.some((q) => /FROM catalog_search_documents WHERE/.test(q))) walked = true;
    if (sql.some((q) => /FROM edition_taxonomy_nodes WHERE taxonomy_node_id=\?/.test(q)))
      genreWalked = true;
    total += statements;
    for (const p of problems) failures.push(`[${name}] ${p}`);
  }
  // Production book pages gather ~700 candidates (ranked books, item and
  // profile neighbours), so every per-chunk lookup there runs ~9 times. Grow
  // the catalog past that and require the round trips to stay flat: a loader
  // that issues one call per 80-id chunk instead of one batch fails here.
  const seed = JSON.parse(fs.readFileSync("src/features/fore/catalog-seed.json", "utf8"))
    .results[0];
  for (let b = 0; b < 8; b++)
    base.seedAdditionalLocalCatalogBooks(
      Array.from({ length: 100 }, (_, i) => ({
        ...seed,
        id: 880001 + b * 100 + i,
        title: `Plan guard ${b * 100 + i}`,
        copyright: false,
      })),
    );
  const neighbor = raw.prepare(
    "INSERT OR REPLACE INTO recommendation_item_neighbors(product_id,neighbor_product_id,strategy,score,model_version,updated_at) VALUES(?,?,'content',?,'plan-guard',?)",
  );
  const synthetic = raw
    .prepare("SELECT id FROM products WHERE source_external_id LIKE '88%' ORDER BY id LIMIT 220")
    .all()
    .map((r) => String(r.id));
  for (const [i, id] of synthetic.entries())
    neighbor.run(anchor, id, 1 - i / 1000, new Date().toISOString());
  const small = Number(
    tripReport
      .find((x) => x.startsWith("book page "))
      ?.split(" ")
      .pop(),
  );
  const large = recordingEnv(base, raw);
  await routes["book page"](large.env);
  const big = large.explain();
  for (const p of big.problems) failures.push(`[book page, large catalog] ${p}`);
  total += big.statements;
  if (big.trips > small + 4)
    failures.push(
      `[book page, large catalog] ${big.trips} round trips vs ${small} on the small catalog: a lookup is not batched`,
    );
  tripReport.push(`book page with ${synthetic.length} more candidates ${big.trips}`);
  assert.ok(synthetic.length >= 200, "large-catalog books were seeded");
  assert.ok(total > 20, "the guard saw the engine's statements");
  if (failures.length) {
    console.error(failures.join("\n\n"));
    assert.fail(`${failures.length} recommendation read(s) scan a catalog-sized table`);
  }
  console.log(
    `Recommendation query plans: ${total} statements across home, Discover and book routes, no full catalog scans; round trips ${tripReport.join(", ")}: PASS`,
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
