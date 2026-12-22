import type { AuthoritySql } from "./legal-authority-core";
import {
  determineTerritories,
  TERRITORY_RULES,
  TERRITORY_RULES_VERSION,
  WORLDWIDE,
  WORLDWIDE_RULE,
  type Contributor,
} from "./territory-term-rules";
import { EXTENDED_TERRITORIES, extensionKey } from "./territory-shelf";

/**
 * Owner-held per-title term determinations that extend a verified US
 * public-domain determination to other countries (see territory-shelf.ts).
 *
 * Facts come from Project Gutenberg's official bulk RDF catalog: every
 * credited contributor (author, translator, editor, illustrator, author of
 * introduction, ...) with their recorded death year. The OWNER recomputes the
 * countries from those facts with its own rules and the current UTC year; a
 * caller never names a country. Each title's facts, source-record digest and
 * determination are kept for audit. A re-determination replaces the title's
 * countries (it can only ever be narrowed by better facts, never widened
 * beyond what the rules allow).
 *
 * Countries without their own rule share ONE worldwide-floor row per title
 * (WORLDWIDE, "001"), so serving every country costs a single extra row per
 * title rather than one per country.
 *
 * This store grants nothing on its own: serving still requires the title's
 * current US rights row and every durable veto for the requested country.
 */
const MAX_RECORDS = 250;
const MAX_CONTRIBUTORS = 40;

export function createTerritoryExtensionSchema(sql: AuthoritySql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS cove_territory_extension_facts(source_id TEXT PRIMARY KEY,rules_version TEXT NOT NULL,determination_year INTEGER NOT NULL,latest_death INTEGER,undecidable TEXT,contributors_json TEXT NOT NULL,record_sha256 TEXT NOT NULL,catalog_sha256 TEXT NOT NULL,determination_sha256 TEXT NOT NULL,determined_ms INTEGER NOT NULL) WITHOUT ROWID",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS cove_territory_extensions(territory TEXT NOT NULL,source_id TEXT NOT NULL,PRIMARY KEY(territory,source_id)) WITHOUT ROWID",
  );
  // Replacing one title's countries must be an index lookup. Without this the
  // per-title delete scans every (territory, title) row while holding the
  // owner's single thread, starving scheduled work and customer requests.
  sql.exec(
    "CREATE INDEX IF NOT EXISTS cove_territory_extensions_source ON cove_territory_extensions(source_id)",
  );
}

const digest = (x: unknown): x is string => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const sourceId = (x: unknown): x is string => typeof x === "string" && /^[1-9][0-9]{0,9}$/.test(x);
const exact = (x: unknown, keys: string) =>
  !!x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).sort().join("|") === keys;
const fail = (reason: string): never => {
  throw Error("territory_extension_" + reason);
};

async function sha256(value: unknown) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function checkedContributors(raw: unknown): Contributor[] {
  if (!Array.isArray(raw) || raw.length > MAX_CONTRIBUTORS) fail("contributors");
  return (raw as unknown[]).map((c) => {
    if (!exact(c, "death|name|role")) fail("contributor");
    const x = c as Contributor;
    if (
      typeof x.name !== "string" ||
      x.name.length > 300 ||
      typeof x.role !== "string" ||
      !/^[a-z]{3}$/.test(x.role) ||
      !(x.death === null || Number.isInteger(x.death))
    )
      fail("contributor");
    return { name: x.name, role: x.role, death: x.death };
  });
}

/** Apply one page of catalog facts. Returns per-page counts only. */
export async function applyTerritoryExtensions(
  sql: AuthoritySql,
  transactionSync: <T>(fn: () => T) => T,
  raw: unknown,
  nowMs: number,
) {
  createTerritoryExtensionSchema(sql);
  if (!exact(raw, "catalogSha256|records")) fail("input");
  const { catalogSha256, records } = raw as { catalogSha256: string; records: unknown };
  if (!digest(catalogSha256)) return fail("catalog");
  if (!Array.isArray(records) || records.length < 1 || records.length > MAX_RECORDS)
    fail("records");
  const year = new Date(nowMs).getUTCFullYear();
  const seen = new Set<string>();
  const rows: Array<{
    sourceId: string;
    contributors: Contributor[];
    recordSha256: string;
    determination: ReturnType<typeof determineTerritories>;
    determinationSha256: string;
  }> = [];
  for (const r of records as unknown[]) {
    if (!exact(r, "contributors|recordSha256|sourceId")) fail("record");
    const x = r as { sourceId: string; recordSha256: string; contributors: unknown };
    if (!sourceId(x.sourceId) || !digest(x.recordSha256) || seen.has(x.sourceId)) fail("record");
    seen.add(x.sourceId);
    const contributors = checkedContributors(x.contributors);
    const determination = determineTerritories(contributors, year);
    // The US is Gutenberg's own determination and AU has its own source.
    determination.territories = determination.territories.filter(
      (t) => t === WORLDWIDE || EXTENDED_TERRITORIES.includes(t),
    );
    const determinationSha256 = await sha256({
      sourceId: x.sourceId,
      recordSha256: x.recordSha256,
      contributors,
      determination,
      bases: determination.territories.map((t) => [
        t,
        t === WORLDWIDE ? WORLDWIDE_RULE.basis : TERRITORY_RULES[t].basis,
      ]),
    });
    rows.push({
      sourceId: x.sourceId,
      contributors,
      recordSha256: x.recordSha256,
      determination,
      determinationSha256,
    });
  }
  // Every statement is metered with the cursor's billing counters so the
  // release can stop a page whose cost is not proportional to its size (an
  // unindexed scan per title once read 42.8B rows in one refresh).
  let rowsRead = 0,
    rowsWritten = 0;
  const run = <T = Record<string, unknown>>(
    query: string,
    ...binds: (string | number | null)[]
  ) => {
    const cursor = sql.exec<T>(query, ...binds);
    const out = cursor.toArray();
    rowsRead += cursor.rowsRead ?? 0;
    rowsWritten += cursor.rowsWritten ?? 0;
    return out;
  };
  // A title whose record, rules and result are unchanged is not rewritten, so
  // a later catalog dump only touches titles whose facts actually changed.
  const current = new Map(
    run<{ source_id: string; determination_sha256: string }>(
      "SELECT f.source_id,f.determination_sha256 FROM json_each(?) j JOIN cove_territory_extension_facts f ON f.source_id=j.value",
      JSON.stringify(rows.map((r) => r.sourceId)),
    ).map((x) => [x.source_id, x.determination_sha256]),
  );
  let cleared = 0,
    undecidable = 0,
    unchanged = 0;
  transactionSync(() => {
    for (const r of rows) {
      if (r.determination.territories.length) cleared++;
      if (r.determination.undecidable) undecidable++;
      if (current.get(r.sourceId) === r.determinationSha256) {
        unchanged++;
        continue;
      }
      run("DELETE FROM cove_territory_extensions WHERE source_id=?", r.sourceId);
      for (const t of r.determination.territories)
        run("INSERT INTO cove_territory_extensions VALUES(?,?)", t, r.sourceId);
      run(
        "INSERT OR REPLACE INTO cove_territory_extension_facts VALUES(?,?,?,?,?,?,?,?,?,?)",
        r.sourceId,
        TERRITORY_RULES_VERSION,
        r.determination.year,
        r.determination.latestDeath,
        r.determination.undecidable,
        JSON.stringify(r.contributors),
        r.recordSha256,
        catalogSha256,
        r.determinationSha256,
        nowMs,
      );
    }
  });
  return {
    schema: "cove.territory-extension-apply.v1",
    rulesVersion: TERRITORY_RULES_VERSION,
    year,
    records: rows.length,
    cleared,
    undecidable,
    unchanged,
    rowsRead,
    rowsWritten,
  };
}

export function territoryExtensionStatus(sql: AuthoritySql) {
  createTerritoryExtensionSchema(sql);
  const facts = sql
    .exec<{ n: number; undecidable: number }>(
      "SELECT COUNT(*) n,COALESCE(SUM(undecidable IS NOT NULL),0) undecidable FROM cove_territory_extension_facts",
    )
    .toArray()[0];
  const territories = Object.fromEntries(
    sql
      .exec<{ territory: string; n: number }>(
        "SELECT territory,COUNT(*) n FROM cove_territory_extensions GROUP BY territory ORDER BY territory",
      )
      .toArray()
      .map((r) => [r.territory, r.n]),
  );
  return {
    schema: "cove.territory-extension-status.v1",
    rulesVersion: TERRITORY_RULES_VERSION,
    titles: facts.n,
    undecidable: facts.undecidable,
    territories,
  };
}

/**
 * Of `sourceIds`, those whose term determination clears `territory`: its own
 * rule, or the worldwide floor for a country without one. One synchronous
 * local read; empty for any non-extended territory.
 */
export function territoryExtensionCleared(
  sql: AuthoritySql,
  territory: string,
  sourceIds: string[],
): Set<string> {
  const key = extensionKey(territory);
  if (!key || !sourceIds.length) return new Set();
  createTerritoryExtensionSchema(sql);
  return new Set(
    sql
      .exec<{ source_id: string }>(
        "SELECT e.source_id FROM json_each(?) j JOIN cove_territory_extensions e ON e.territory=? AND e.source_id=j.value",
        JSON.stringify(sourceIds),
        key,
      )
      .toArray()
      .map((r) => r.source_id),
  );
}

export { EXTENDED_TERRITORIES };
