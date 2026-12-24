/**
 * The storefront rights clock: one value per territory that changes whenever
 * anything that decides whether a title may be shown there changes. The edge
 * Worker keys signed-out book and category HTML on it, so a cached page can
 * never outlive a withdrawal, fence, denial or rights edit.
 *
 * Inputs of recoveryFreeRows / filterCurrentRecoveryRows and where they move:
 *  - primary D1 rights tables (grants, grant territories, evidence, source
 *    cache rights columns, markets, offers): cove_storefront_rights_revision,
 *    bumped by triggers in infra/storefront-rights/0001_rights_revision.sql;
 *  - primary D1 catalog tables (products, editions, assets, search documents):
 *    cove_query_revision, bumped by infra/catalog-query/0002_source_revision.sql;
 *  - owner SQLite vetoes: cove_storefront_rights_clock, bumped by the triggers
 *    below, scoped to the territory a row names ('*' for every territory);
 *  - the owner baseline clock and market withdrawal, read directly.
 * Any missing table, row or trigger, or a time-bounded grant or offer (a right
 * that changes with the clock alone), makes the answer uncacheable.
 */
import type { AuthoritySql } from "./legal-authority-core";
import { baselineClock } from "./current-legal-owner-baseline";
import { marketIsWithdrawn } from "./market-authority-core";
import { createTerritoryExtensionSchema } from "./territory-extension";
import { extensionKey, rightsTerritory } from "./territory-shelf";
import { sha256Hex } from "../features/fore/gutenberg-federation.server";

export const storefrontRightsClockPath = "/production/storefront-rights-clock";
export const storefrontRightsClockPublicPath = "/api/fore/storefront/rights-clock";

type D1Like = {
  prepare(query: string): {
    bind(...values: unknown[]): { first<T = Record<string, unknown>>(): Promise<T | null> };
  };
};
export type StorefrontRightsClockEnv = { PRIMARY_DB?: unknown };
export type StorefrontRightsClock =
  | { cacheable: true; territory: string; clock: string }
  | { cacheable: false; territory: string; reason: string };

const CLOCK = "cove_storefront_rights_clock";
/** Owner tables read by filterCurrentRecoveryRows, and the clock scope a row moves. */
export const OWNER_RIGHTS_SOURCES = [
  ["cove_legal_fences", "territory"],
  ["cove_market_withdrawals", "territory"],
  ["cove_territory_extensions", "'x:'||territory"],
  ["cove_publication_commands", "'*'"],
  ["cove_commercial_subject_denials", "'*'"],
  ["cove_commercial_authority", "'*'"],
] as const;
const OPS = ["insert", "update", "delete"] as const;
const ownerTrigger = (table: string, op: string) => `cove_rights_clock_${table}_${op}`;
const OWNER_TRIGGERS = OWNER_RIGHTS_SOURCES.flatMap(([table]) =>
  OPS.map((op) => ownerTrigger(table, op)),
);

/** Primary D1 triggers that must all exist for the D1 revisions to be complete. */
export const D1_RIGHTS_TABLES = [
  "gutenberg_source_cache",
  "rights_grants",
  "rights_grant_territories",
  "gutenberg_rights_evidence",
  "storefront_markets",
  "offers",
] as const;
export const D1_CATALOG_TABLES = [
  "asset_versions",
  "catalog_search_documents",
  "categories",
  "contributors",
  "digital_assets",
  "edition_categories",
  "edition_contributors",
  "edition_languages",
  "edition_taxonomy_nodes",
  "editions",
  "products",
  "publishers",
  "series",
  "series_memberships",
  "storefront_taxonomies",
  "storefront_taxonomy_node_localizations",
  "storefront_taxonomy_nodes",
] as const;
export const D1_CLOCK_TRIGGERS = [
  ...D1_RIGHTS_TABLES.flatMap((t) => OPS.map((op) => `cove_rights_rev_${t}_${op}`)),
  ...D1_CATALOG_TABLES.flatMap((t) => OPS.map((op) => `cove_query_${t}_${op}`)),
];
export const d1ClockSql =
  "SELECT r.epoch rightsEpoch,r.revision rightsRevision,r.timed timed,q.epoch catalogEpoch,q.revision catalogRevision " +
  "FROM cove_storefront_rights_revision r CROSS JOIN cove_query_revision q WHERE r.singleton=1 AND q.singleton=1";
/** A full sqlite_master scan (about 2,200 rows), so it runs at most every 10 s. */
export const d1TriggerSql =
  "SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name IN (SELECT value FROM json_each(?))";
export const D1_TRIGGER_CHECK_MS = 10_000;
let d1TriggersVerifiedAt = Number.NEGATIVE_INFINITY;

function bump(row: "NEW" | "OLD", scope: string) {
  const value = scope.replaceAll("territory", row + ".territory");
  return `INSERT INTO ${CLOCK}(scope,seq) VALUES(${value},1) ON CONFLICT(scope) DO UPDATE SET seq=seq+1;`;
}
function installedTriggers(sql: AuthoritySql) {
  return sql
    .exec<{ n: number }>(
      "SELECT count(*) n FROM sqlite_master WHERE type='trigger' AND name IN (SELECT value FROM json_each(?))",
      JSON.stringify(OWNER_TRIGGERS),
    )
    .toArray()[0].n;
}

/**
 * Idempotent. Installs the clock and its triggers on every owner table that
 * exists. Whenever a trigger had to be (re)created, writes made while it was
 * missing were not counted, so every territory's clock moves.
 */
export function installStorefrontRightsClock(sql: AuthoritySql) {
  createTerritoryExtensionSchema(sql);
  sql.exec(
    `CREATE TABLE IF NOT EXISTS ${CLOCK}(scope TEXT PRIMARY KEY,seq INTEGER NOT NULL CHECK(seq>=0)) WITHOUT ROWID`,
  );
  sql.exec(
    `INSERT OR IGNORE INTO ${CLOCK}(scope,seq) VALUES('#epoch',abs(random()) % 9007199254740991)`,
  );
  if (installedTriggers(sql) === OWNER_TRIGGERS.length) return true;
  const tables = new Set(
    sql
      .exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table'")
      .toArray()
      .map((r) => r.name),
  );
  for (const [table, scope] of OWNER_RIGHTS_SOURCES) {
    if (!tables.has(table)) continue;
    for (const op of OPS) {
      const body =
        op === "insert"
          ? bump("NEW", scope)
          : op === "delete"
            ? bump("OLD", scope)
            : bump("OLD", scope) + "\n" + bump("NEW", scope);
      sql.exec(
        `CREATE TRIGGER IF NOT EXISTS ${ownerTrigger(table, op)} AFTER ${op.toUpperCase()} ON ${table} BEGIN\n${body}\nEND`,
      );
    }
  }
  moveEveryTerritory(sql);
  return installedTriggers(sql) === OWNER_TRIGGERS.length;
}

/** Synchronous owner part: no await between its reads. */
function ownerState(sql: AuthoritySql, territory: string) {
  if (installedTriggers(sql) !== OWNER_TRIGGERS.length) return null;
  const rights = rightsTerritory(territory);
  const key = extensionKey(territory);
  const scopes = ["#epoch", "*", territory, rights || "", key ? "x:" + key : ""];
  const seq = Object.fromEntries(
    sql
      .exec<{ scope: string; seq: number }>(
        `SELECT scope,seq FROM ${CLOCK} WHERE scope IN (SELECT value FROM json_each(?))`,
        JSON.stringify(scopes),
      )
      .toArray()
      .map((r) => [r.scope, r.seq]),
  );
  if (typeof seq["#epoch"] !== "number") return null;
  const clock = baselineClock(sql);
  return JSON.stringify([
    scopes.map((s) => seq[s] ?? 0),
    clock.ownerEpoch,
    clock.withdrawalSequence,
    marketIsWithdrawn(sql, territory),
  ]);
}

function moveEveryTerritory(sql: AuthoritySql) {
  sql.exec(
    `INSERT INTO ${CLOCK}(scope,seq) VALUES('*',1) ON CONFLICT(scope) DO UPDATE SET seq=seq+1`,
  );
}

export async function storefrontRightsClock(
  env: StorefrontRightsClockEnv,
  sql: AuthoritySql,
  raw: unknown,
  nowMs = Date.now(),
): Promise<StorefrontRightsClock> {
  const territory = (raw as { territory?: unknown } | null)?.territory;
  if (typeof territory !== "string" || !/^[A-Z]{2}$/.test(territory))
    throw Error("storefront_rights_clock_scope_invalid");
  const no = (reason: string): StorefrontRightsClock => ({ cacheable: false, territory, reason });
  if (!rightsTerritory(territory)) return no("territory");
  // The synthetic QA journal certifies an exact table set; never add to it.
  if (
    sql
      .exec("SELECT 1 FROM sqlite_master WHERE name='cove_qa_current_owner_mutation_fence'")
      .toArray().length
  )
    return no("qa_journal");
  if (!installStorefrontRightsClock(sql)) return no("owner_triggers");
  const before = ownerState(sql, territory);
  if (!before) return no("owner_clock");
  const db = env.PRIMARY_DB as D1Like | undefined;
  if (!db) return no("primary");
  let d1: Record<string, unknown> | null;
  try {
    // A primary trigger can only disappear through a schema change. It is
    // detected within D1_TRIGGER_CHECK_MS, and detection moves every
    // territory's clock, so no page cached before a write the missing trigger
    // failed to count can be served again, even once the trigger is restored.
    if (nowMs - d1TriggersVerifiedAt >= D1_TRIGGER_CHECK_MS) {
      const found = await db.prepare(d1TriggerSql).bind(JSON.stringify(D1_CLOCK_TRIGGERS)).first();
      if (Number(found?.n) !== D1_CLOCK_TRIGGERS.length) {
        d1TriggersVerifiedAt = Number.NEGATIVE_INFINITY;
        moveEveryTerritory(sql);
        return no("primary_triggers");
      }
      d1TriggersVerifiedAt = nowMs;
    }
    d1 = await db.prepare(d1ClockSql).bind().first();
  } catch {
    return no("primary_clock");
  }
  if (!d1) return no("primary_clock");
  if (d1.timed !== 0) return no("timed_rights");
  // The D1 read yields to other owner requests. A veto committed meanwhile
  // means the D1 value cannot be paired with either owner state.
  if (ownerState(sql, territory) !== before) return no("owner_moved");
  const clock = (
    await sha256Hex(
      JSON.stringify([
        territory,
        before,
        d1.rightsEpoch,
        d1.rightsRevision,
        d1.catalogEpoch,
        d1.catalogRevision,
      ]),
    )
  ).slice(0, 32);
  return { cacheable: true, territory, clock };
}
