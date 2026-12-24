// The storefront rights clock must move for every change that decides whether
// a title may be shown in a territory, and only then be cacheable.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "rights-clock-"));
try {
  const entry = join(dir, "entry.ts");
  const out = join(dir, "entry.mjs");
  await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
        export * from "./src/storefront-strangler/storefront-rights-clock";
        export { createAuthoritySchema } from "./src/storefront-strangler/legal-authority-core";
        export { createCommercialAuthoritySchema } from "./src/storefront-strangler/commercial-legal-core";
        export { createMarketAuthoritySchema } from "./src/storefront-strangler/market-authority-core";
        export { createCurrentLegalBaselineSchema } from "./src/storefront-strangler/current-legal-owner-baseline";
        export { extensionKey, rightsTerritory, EXTENDED_TERRITORIES, WORLDWIDE_TERRITORIES } from "./src/storefront-strangler/territory-shelf";
      `,
    },
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "node",
    external: ["cloudflare:*"],
    logLevel: "error",
  });
  void entry;
  const m = await import(pathToFileURL(out).href);

  const ownerDb = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...params) {
      const q = ownerDb.prepare(query);
      const rows = q.columns().length ? q.all(...params) : (q.run(...params), []);
      return { toArray: () => rows };
    },
  };
  m.createAuthoritySchema(sql);
  m.createCommercialAuthoritySchema(sql);
  m.createMarketAuthoritySchema(sql);
  m.createCurrentLegalBaselineSchema(sql);
  ownerDb.exec("INSERT OR IGNORE INTO cove_baseline_clock VALUES(1,1,0)");

  const primary = new DatabaseSync(":memory:");
  for (const t of m.D1_CATALOG_TABLES) primary.exec(`CREATE TABLE ${t}(id TEXT, note TEXT)`);
  primary.exec(
    `CREATE TABLE gutenberg_source_cache(id TEXT PRIMARY KEY,title TEXT,download_count INTEGER,copyright INTEGER,ingest_status TEXT,source_id TEXT,source_item_id TEXT,rights_status TEXT,rights_territories_json TEXT,rights_evidence_id TEXT,commercial_use_status TEXT,canonicalization_version TEXT,last_seen_at TEXT)`,
  );
  primary.exec(
    `CREATE TABLE rights_grants(id TEXT PRIMARY KEY,status TEXT,starts_at TEXT,ends_at TEXT)`,
  );
  primary.exec(`CREATE TABLE rights_grant_territories(grant_id TEXT,territory_code TEXT)`);
  primary.exec(`CREATE TABLE gutenberg_rights_evidence(id TEXT PRIMARY KEY,status TEXT)`);
  primary.exec(`CREATE TABLE storefront_markets(country_code TEXT PRIMARY KEY,market_status TEXT)`);
  primary.exec(
    `CREATE TABLE offers(id TEXT PRIMARY KEY,active INTEGER,starts_at TEXT,ends_at TEXT)`,
  );
  primary.exec(
    "INSERT INTO gutenberg_source_cache(id,title,rights_status) VALUES('1342','Pride','public-domain')",
  );
  primary.exec("INSERT INTO rights_grants VALUES('g1','active',NULL,NULL)");
  primary.exec("INSERT INTO offers VALUES('o1',1,NULL,NULL)");
  primary.exec("INSERT INTO products VALUES('prd_gutenberg_1342','x')");
  const env = {
    PRIMARY_DB: {
      onRead: null,
      triggerScans: 0,
      prepare(query) {
        if (query.includes("sqlite_master")) env.PRIMARY_DB.triggerScans++;
        return {
          bind: (...values) => ({
            first: async () => {
              const row = primary.prepare(query).get(...values) ?? null;
              const hook = env.PRIMARY_DB.onRead;
              env.PRIMARY_DB.onRead = null;
              if (hook) hook();
              return row ? { ...row } : null;
            },
          }),
        };
      },
    },
  };
  // Each call is 20 s after the last unless stated, so the primary trigger
  // check runs every time; throttling is tested separately below.
  let now = 1_000_000;
  const clock = (territory, advance = 20_000) =>
    m.storefrontRightsClock(env, sql, { territory }, (now += advance));
  const value = async (territory) => {
    const result = await clock(territory);
    assert.equal(result.cacheable, true, JSON.stringify(result));
    return result.clock;
  };

  // Without the primary migrations the answer is never cacheable.
  assert.deepEqual(await clock("US"), {
    cacheable: false,
    territory: "US",
    reason: "primary_triggers",
  });
  primary.exec(readFileSync("infra/catalog-query/0002_source_revision.sql", "utf8"));
  assert.equal((await clock("US")).reason, "primary_triggers");
  primary.exec(readFileSync("infra/storefront-rights/0001_rights_revision.sql", "utf8"));
  // Re-applying the migration is harmless.
  primary.exec(readFileSync("infra/storefront-rights/0001_rights_revision.sql", "utf8"));

  const extended = m.EXTENDED_TERRITORIES[0];
  const worldwide = m.WORLDWIDE_TERRITORIES.find(
    (t) => m.rightsTerritory(t) === "US" && m.extensionKey(t) !== t,
  );
  assert.ok(extended && worldwide, "fixture territories");
  const all = ["US", "AU", extended, worldwide];
  const snapshot = async () =>
    Object.fromEntries(await Promise.all(all.map(async (t) => [t, await value(t)])));
  let before = await snapshot();
  assert.deepEqual(await snapshot(), before, "stable while nothing changes");
  assert.equal(new Set(Object.values(before)).size, all.length, "territories never share a key");
  for (const t of ["XX", "ZZ"]) assert.equal((await clock(t)).cacheable, false);
  await assert.rejects(() => clock("us"));

  const expectMoved = async (label, change, moved) => {
    change();
    const after = await snapshot();
    for (const t of all)
      assert.equal(
        after[t] !== before[t],
        moved.includes(t),
        `${label}: ${t} ${moved.includes(t) ? "must" : "must not"} move`,
      );
    before = after;
  };
  // Owner vetoes, scoped exactly as filterCurrentRecoveryRows reads them.
  await expectMoved(
    "US fence",
    () => ownerDb.exec("INSERT INTO cove_legal_fences VALUES('1342','US',1,'deny')"),
    ["US", extended, worldwide],
  );
  await expectMoved(
    "fence lifted",
    () =>
      ownerDb.exec("UPDATE cove_legal_fences SET verdict='allow',revision=2 WHERE territory='US'"),
    ["US", extended, worldwide],
  );
  await expectMoved(
    "fence deleted",
    () => ownerDb.exec("DELETE FROM cove_legal_fences WHERE territory='US'"),
    ["US", extended, worldwide],
  );
  await expectMoved(
    "AU fence",
    () => ownerDb.exec("INSERT INTO cove_legal_fences VALUES('1342','AU',1,'deny')"),
    ["AU"],
  );
  await expectMoved(
    "extended fence",
    () => ownerDb.exec(`INSERT INTO cove_legal_fences VALUES('1342','${extended}',1,'deny')`),
    [extended],
  );
  await expectMoved(
    "global fence",
    () => ownerDb.exec("INSERT INTO cove_legal_fences VALUES('11','*',1,'deny')"),
    all,
  );
  await expectMoved(
    "market withdrawal",
    () =>
      ownerDb.exec(`INSERT INTO cove_market_withdrawals VALUES('${worldwide}','op1','2026-12-24')`),
    [worldwide],
  );
  await expectMoved(
    "extension cleared",
    () => ownerDb.exec(`INSERT INTO cove_territory_extensions VALUES('${extended}','1342')`),
    [extended],
  );
  await expectMoved(
    "worldwide extension",
    () =>
      ownerDb.exec(
        `INSERT INTO cove_territory_extensions VALUES('${m.extensionKey(worldwide)}','1342')`,
      ),
    [worldwide],
  );
  await expectMoved(
    "extension withdrawn",
    () => ownerDb.exec(`DELETE FROM cove_territory_extensions WHERE territory='${extended}'`),
    [extended],
  );
  await expectMoved(
    "publication pending",
    () =>
      ownerDb.exec(
        "INSERT INTO cove_publication_commands(operation_id,product_id,command_sha256,epoch,state) VALUES('p1','prd_gutenberg_1342','x',1,'pending')",
      ),
    all,
  );
  await expectMoved(
    "publication committed",
    () => ownerDb.exec("UPDATE cove_publication_commands SET state='committed'"),
    all,
  );
  const denialCols = ownerDb.prepare("PRAGMA table_info(cove_commercial_subject_denials)").all();
  await expectMoved(
    "grant denied",
    () =>
      ownerDb
        .prepare(
          `INSERT INTO cove_commercial_subject_denials(${denialCols.map((c) => c.name).join(",")}) VALUES(${denialCols.map(() => "?").join(",")})`,
        )
        .run(
          ...denialCols.map((c) =>
            c.name === "subject_kind" ? "grant" : c.type === "INTEGER" ? 1 : "g1",
          ),
        ),
    all,
  );
  const authorityCols = ownerDb.prepare("PRAGMA table_info(cove_commercial_authority)").all();
  await expectMoved(
    "commercial deny",
    () =>
      ownerDb
        .prepare(
          `INSERT INTO cove_commercial_authority(${authorityCols.map((c) => c.name).join(",")}) VALUES(${authorityCols.map(() => "?").join(",")})`,
        )
        .run(
          ...authorityCols.map((c) =>
            c.name === "verdict" ? "deny" : c.type === "INTEGER" ? 1 : "prd_gutenberg_1342",
          ),
        ),
    all,
  );
  await expectMoved(
    "baseline invalidated",
    () =>
      ownerDb.exec(
        "UPDATE cove_baseline_clock SET owner_epoch=owner_epoch+1,withdrawal_sequence=withdrawal_sequence+1",
      ),
    all,
  );

  // Primary D1 rights and catalog rows.
  await expectMoved(
    "grant revoked",
    () => primary.exec("UPDATE rights_grants SET status='revoked'"),
    all,
  );
  await expectMoved(
    "grant territory",
    () => primary.exec("INSERT INTO rights_grant_territories VALUES('g1','US')"),
    all,
  );
  await expectMoved(
    "evidence",
    () => primary.exec("INSERT INTO gutenberg_rights_evidence VALUES('e1','approved')"),
    all,
  );
  await expectMoved(
    "market",
    () => primary.exec("INSERT INTO storefront_markets VALUES('US','active')"),
    all,
  );
  await expectMoved(
    "source rights",
    () => primary.exec("UPDATE gutenberg_source_cache SET rights_status='copyrighted'"),
    all,
  );
  await expectMoved(
    "source sighting is not a rights change",
    () => primary.exec("UPDATE gutenberg_source_cache SET last_seen_at='now',download_count=5"),
    [],
  );
  await expectMoved("offer withdrawn", () => primary.exec("UPDATE offers SET active=0"), all);
  await expectMoved(
    "catalog suppression",
    () =>
      primary.exec(
        "INSERT INTO catalog_search_documents VALUES('prd_gutenberg_1342','suppressed')",
      ),
    all,
  );
  await expectMoved("product edit", () => primary.exec("UPDATE products SET note='y'"), all);

  // The halves are read separately (in production, concurrently). A veto
  // committed between them yields a clock that the very next read differs
  // from, so the edge's before/after comparison never stores or serves a page
  // rendered across it.
  {
    const ownerHalf = await m.ownerRightsClock(env, sql, { territory: "US" }, (now += 20_000));
    ownerDb.exec("INSERT INTO cove_legal_fences VALUES('12','US',1,'deny')");
    const primaryHalf = await m.primaryRightsClock(env.PRIMARY_DB);
    const split = await m.combineRightsClock(ownerHalf, primaryHalf);
    assert.equal(split.cacheable, true);
    assert.notEqual(split.clock, await value("US"), "a veto between the halves moves the clock");
    assert.deepEqual(await m.combineRightsClock(ownerHalf, { ok: false, reason: "timed_rights" }), {
      cacheable: false,
      territory: "US",
      reason: "timed_rights",
    });
    assert.equal(
      (await m.combineRightsClock({ cacheable: false, territory: "US", reason: "x" }, primaryHalf))
        .reason,
      "x",
    );
  }
  before = await snapshot();

  // A lost owner trigger is reinstalled and every clock moves past the gap.
  ownerDb.exec("DROP TRIGGER cove_rights_clock_cove_legal_fences_insert");
  ownerDb.exec("INSERT INTO cove_legal_fences VALUES('13','AU',1,'deny')");
  const reinstalled = await snapshot();
  for (const t of all) assert.notEqual(reinstalled[t], before[t], "reinstall moves " + t);
  before = reinstalled;

  // A lost primary trigger makes every page uncacheable until it is restored.
  // The full schema scan runs at most once per window, not on every page.
  env.PRIMARY_DB.triggerScans = 0;
  await clock("US", m.D1_TRIGGER_CHECK_MS);
  for (let i = 0; i < 5; i++) await clock("US", 1000);
  assert.equal(env.PRIMARY_DB.triggerScans, 1, "one scan per window");
  await clock("US", m.D1_TRIGGER_CHECK_MS);
  assert.equal(env.PRIMARY_DB.triggerScans, 2);
  before = await snapshot();

  primary.exec("DROP TRIGGER cove_rights_rev_rights_grants_update");
  assert.equal((await clock("US")).reason, "primary_triggers");
  primary.exec("DROP TRIGGER cove_query_products_update");
  assert.equal((await clock("US")).reason, "primary_triggers");
  primary.exec(readFileSync("infra/storefront-rights/0001_rights_revision.sql", "utf8"));
  primary.exec(readFileSync("infra/catalog-query/0002_source_revision.sql", "utf8"));
  assert.equal((await clock("US")).cacheable, true);
  // Restoring a lost trigger never revives a page cached before the gap.
  const restored = await snapshot();
  for (const t of all) assert.notEqual(restored[t], before[t], "detection moves " + t);
  // Detection alone moves every clock, even if the trigger is restored by a
  // schema change that does not move any revision.
  before = restored;
  primary.exec("DROP TRIGGER cove_query_editions_delete");
  assert.equal((await clock("AU")).reason, "primary_triggers");
  primary.exec(
    "CREATE TRIGGER cove_query_editions_delete BEFORE DELETE ON editions BEGIN UPDATE cove_query_revision SET revision=revision+1 WHERE singleton=1; END",
  );
  const recreated = await snapshot();
  for (const t of all) assert.notEqual(recreated[t], before[t], "recreated trigger moves " + t);

  // A time-bounded right can lapse without any write: never cacheable again.
  primary.exec("INSERT INTO offers VALUES('o2',1,NULL,'2027-01-01T00:00:00Z')");
  assert.equal((await clock("US")).reason, "timed_rights");
  primary.exec("DELETE FROM offers WHERE id='o2'");
  assert.equal((await clock("US")).reason, "timed_rights", "timed is sticky");
  primary.exec("UPDATE cove_storefront_rights_revision SET timed=0");
  primary.exec("UPDATE rights_grants SET ends_at='2027-01-01T00:00:00Z'");
  assert.equal((await clock("US")).reason, "timed_rights");
  // The migration marks existing time-bounded rows.
  const fresh = new DatabaseSync(":memory:");
  fresh.exec(
    primary
      .prepare(
        "SELECT group_concat(sql,';') s FROM sqlite_master WHERE type='table' AND name NOT LIKE 'cove_%'",
      )
      .get().s,
  );
  fresh.exec("INSERT INTO rights_grants VALUES('g9','active','2026-01-01',NULL)");
  fresh.exec(readFileSync("infra/storefront-rights/0001_rights_revision.sql", "utf8"));
  assert.equal(fresh.prepare("SELECT timed FROM cove_storefront_rights_revision").get().timed, 1);

  // The synthetic QA journal's exact table set is never extended.
  const qa = new DatabaseSync(":memory:");
  const qaSql = {
    exec: (q, ...p) => {
      const s = qa.prepare(q);
      const r = s.columns().length ? s.all(...p) : (s.run(...p), []);
      return { toArray: () => r };
    },
  };
  qa.exec("CREATE TABLE cove_qa_current_owner_mutation_fence(slot INTEGER)");
  assert.equal(
    (await m.storefrontRightsClock(env, qaSql, { territory: "US" })).reason,
    "qa_journal",
  );
  assert.equal(
    qa.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'cove_storefront%'").get().n,
    0,
  );
  console.log(
    "PASS: storefront rights clock moves for every rights change, per territory, and fails closed",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
