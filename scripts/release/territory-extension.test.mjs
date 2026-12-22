import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";

async function load(entry) {
  const bundle = await build({
    entryPoints: [entry],
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    external: ["cloudflare:*", "node:*"],
    write: false,
    logLevel: "silent",
  });
  return import(
    "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
  );
}
const ext = await load("src/storefront-strangler/territory-extension.ts");
const shelf = await load("src/storefront-strangler/territory-shelf.ts");
const rules = await load("src/storefront-strangler/territory-term-rules.ts");

// The owner's synchronous SQL surface over an in-memory SQLite database.
function storage() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...binds) {
      const rows = db.prepare(query).all(...binds);
      return { toArray: () => rows };
    },
  };
  return {
    db,
    sql,
    transactionSync(fn) {
      db.exec("BEGIN");
      try {
        const out = fn();
        db.exec("COMMIT");
        return out;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
}
const hash = (c) => c.repeat(64);
const at2026 = Date.UTC(2026, 5, 1);
const person = (name, death, role = "aut") => ({ name, role, death });

test("the shelf map: US and AU are native, every other rule country extends the US", () => {
  assert.equal(shelf.rightsTerritory("US"), "US");
  assert.equal(shelf.rightsTerritory("AU"), "AU");
  for (const c of ["CA", "GB", "DE", "FR", "JP", "MX", "ZA"]) {
    assert.equal(shelf.rightsTerritory(c), "US");
    assert.ok(shelf.isExtendedTerritory(c) && shelf.isShelfTerritory(c));
  }
  // Every other assigned country is served by the worldwide floor.
  for (const c of ["SE", "CN", "RU", "NG", "AR", "XK", "FI"]) {
    assert.equal(shelf.rightsTerritory(c), "US");
    assert.ok(shelf.isExtendedTerritory(c) && shelf.isShelfTerritory(c));
    assert.equal(shelf.extensionKey(c), "001");
  }
  for (const c of ["CA", "FR", "MX"]) assert.equal(shelf.extensionKey(c), c);
  for (const c of ["US", "AU", "XX", "T1", "ZZ", "EU", "", null, "us"])
    assert.equal(shelf.extensionKey(c), null);
  for (const c of ["XX", "T1", "ZZ", "EU", "AP", "", null, "us", "001"]) {
    assert.equal(shelf.rightsTerritory(c), null);
    assert.equal(shelf.isShelfTerritory(c), false);
  }
  assert.ok(shelf.WORLDWIDE_TERRITORIES.length > 200);
  assert.ok(
    !shelf.WORLDWIDE_TERRITORIES.some(
      (c) => c === "US" || c === "AU" || shelf.EXTENDED_TERRITORIES.includes(c),
    ),
  );
  assert.ok(
    !shelf.EXTENDED_TERRITORIES.includes("US") && !shelf.EXTENDED_TERRITORIES.includes("AU"),
  );
  assert.equal(shelf.marketCurrency("CA"), "CAD");
  assert.equal(shelf.marketCurrency("DE"), "EUR");
  assert.equal(shelf.marketCurrency("FI"), "EUR");
  assert.equal(shelf.marketCurrency("SE"), "USD");
});

test("the worldwide floor is life+100 and never overrides a country's own rule", () => {
  const at = (contributors) => rules.determineTerritories(contributors, 2026).territories;
  // Died 1925: 1925+100 expired at the end of 2025.
  assert.ok(at([person("A", 1925)]).includes("001"));
  assert.ok(!at([person("A", 1926)]).includes("001"));
  // Every contributor counts: a later translator keeps it protected.
  assert.ok(!at([person("A", 1850), person("T", 1960, "trl")]).includes("001"));
  // France's +30 for authors who died in a World War can exceed 100 years:
  // the floor clears it elsewhere, France keeps its own stricter rule.
  const war = at([person("A", 1918)]);
  assert.ok(war.includes("001") && !war.includes("FR") && war.includes("GB"));
  assert.ok(!at([person("Anonymous", null)]).includes("001"));
});

test("the owner computes countries from facts; callers never name a country", async () => {
  const s = storage();
  const apply = (records) =>
    ext.applyTerritoryExtensions(
      s.sql,
      (fn) => s.transactionSync(fn),
      { catalogSha256: hash("c"), records },
      at2026,
    );
  const r = await apply([
    { sourceId: "1342", recordSha256: hash("a"), contributors: [person("Austen, Jane", 1817)] },
    {
      sourceId: "98",
      recordSha256: hash("b"),
      contributors: [person("Dickens, Charles", 1870), person("Later, Ill", 1970, "ill")],
    },
    { sourceId: "7", recordSha256: hash("d"), contributors: [person("Anonymous", null)] },
  ]);
  assert.equal(r.year, 2026);
  assert.equal(r.records, 3);
  assert.equal(r.cleared, 2);
  assert.equal(r.undecidable, 1);
  const cleared = (t) =>
    [...ext.territoryExtensionCleared(s.sql, t, ["1342", "98", "7", "5"])].sort();
  assert.deepEqual(cleared("GB"), ["1342"]);
  assert.deepEqual(cleared("CA"), ["1342", "98"]);
  assert.deepEqual(cleared("ZA"), ["1342", "98"]);
  // Worldwide-floor countries: only every-contributor life+100.
  assert.deepEqual(cleared("SE"), ["1342"]);
  assert.deepEqual(cleared("CN"), ["1342"]);
  assert.deepEqual(cleared("XX"), []);
  // Native territories are never extension-served.
  assert.deepEqual(cleared("US"), []);
  assert.deepEqual(cleared("AU"), []);
  const status = ext.territoryExtensionStatus(s.sql);
  assert.equal(status.titles, 3);
  assert.equal(status.undecidable, 1);
  assert.equal(status.territories.US, undefined);
  assert.equal(status.territories.AU, undefined);
  assert.equal(status.territories.CA, 2);
  assert.equal(status.territories.GB, 1);
  assert.equal(status.territories["001"], 1);
  assert.equal(status.territories.SE, undefined);
  // Audit facts are stored with the determination.
  const facts = s.db
    .prepare("SELECT * FROM cove_territory_extension_facts WHERE source_id='98'")
    .get();
  assert.equal(facts.latest_death, 1970);
  assert.equal(facts.record_sha256, hash("b"));
  assert.equal(facts.catalog_sha256, hash("c"));
  assert.match(facts.determination_sha256, /^[a-f0-9]{64}$/);
  assert.equal(JSON.parse(facts.contributors_json).length, 2);
  // Better facts replace the title's countries entirely.
  await apply([
    {
      sourceId: "1342",
      recordSha256: hash("e"),
      contributors: [person("Austen, Jane", 1817), person("Editor", null, "edt")],
    },
  ]);
  assert.deepEqual(cleared("GB"), []);
  assert.deepEqual(cleared("CA"), ["98"]);
});

test("malformed pages are rejected whole", async () => {
  const s = storage();
  const apply = (raw) =>
    ext.applyTerritoryExtensions(s.sql, (fn) => s.transactionSync(fn), raw, at2026);
  const ok = { sourceId: "1", recordSha256: hash("a"), contributors: [person("A", 1800)] };
  for (const raw of [
    {},
    { catalogSha256: "x", records: [ok] },
    { catalogSha256: hash("c"), records: [] },
    { catalogSha256: hash("c"), records: [ok, ok] },
    { catalogSha256: hash("c"), records: [{ ...ok, territories: ["GB"] }] },
    { catalogSha256: hash("c"), records: [{ ...ok, sourceId: "pgau_x" }] },
    {
      catalogSha256: hash("c"),
      records: [{ ...ok, contributors: [{ name: "A", role: "author", death: 1800 }] }],
    },
    { catalogSha256: hash("c"), records: [ok], territories: ["GB"] },
    {
      catalogSha256: hash("c"),
      records: Array.from({ length: 251 }, (_, i) => ({ ...ok, sourceId: String(i + 1) })),
    },
  ])
    await assert.rejects(apply(raw), /territory_extension_/);
  assert.equal(ext.territoryExtensionStatus(s.sql).titles, 0);
});

test("serving: an extended country needs the US row, its own clearance and no fence on either", async () => {
  const bundle = await build({
    entryPoints: ["src/storefront-strangler/production-existing-free-recovery.ts"],
    bundle: true,
    format: "esm",
    platform: "node",
    external: ["cloudflare:*"],
    write: false,
    logLevel: "silent",
  });
  const recovery = await import(
    "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
  );
  const s = storage();
  s.db.exec(`
    CREATE TABLE cove_baseline_clock(singleton INTEGER PRIMARY KEY,owner_epoch INTEGER,withdrawal_sequence INTEGER);
    INSERT INTO cove_baseline_clock VALUES(1,3,4);
    CREATE TABLE cove_baseline_head(singleton INTEGER PRIMARY KEY,generation INTEGER);
    CREATE TABLE cove_baseline_generations(generation INTEGER);
    CREATE TABLE cove_market_withdrawals(territory TEXT);
    CREATE TABLE cove_legal_fences(source_id TEXT,territory TEXT,verdict TEXT);
    CREATE TABLE cove_publication_commands(product_id TEXT,state TEXT);
    CREATE TABLE cove_commercial_subject_denials(subject_kind TEXT,subject_id TEXT);
    CREATE TABLE cove_commercial_authority(product_id TEXT,verdict TEXT);
  `);
  await ext.applyTerritoryExtensions(
    s.sql,
    (fn) => s.transactionSync(fn),
    {
      catalogSha256: hash("c"),
      records: [
        { sourceId: "1342", recordSha256: hash("a"), contributors: [person("Austen", 1817)] },
        { sourceId: "98", recordSha256: hash("b"), contributors: [person("Living", 1990)] },
      ],
    },
    at2026,
  );
  // Rows as the US rights query returns them (USD, US grant).
  const row = (id) => ({
    productId: "prd_gutenberg_" + id,
    publicId: null,
    sourceId: id,
    editionId: "ed_gutenberg_" + id,
    objectKey: "epubs/" + id + ".epub",
    assetHash: hash("f"),
    downloadable: 1,
    grantId: "right_gutenberg_us_" + id,
    currency: "USD",
    versionNumber: 1,
    sourceUrl: null,
  });
  const rows = [row("1342"), row("98")];
  const clock = { ownerEpoch: 3, withdrawalSequence: 4 };
  const ids = (territory, compact) =>
    recovery
      .filterCurrentRecoveryRows(s.sql, territory, clock, rows, compact)
      .map((r) => [r.sourceId, r.currency]);
  for (const compact of [false, true]) {
    assert.deepEqual(ids("US", compact), [
      ["1342", "USD"],
      ["98", "USD"],
    ]);
    assert.deepEqual(ids("GB", compact), [["1342", "GBP"]]);
    assert.deepEqual(ids("DE", compact), [["1342", "EUR"]]);
    // No own rule: the worldwide floor (life+100) decides.
    assert.deepEqual(ids("CN", compact), [["1342", "USD"]]);
    assert.deepEqual(ids("FI", compact), [["1342", "EUR"]]);
    // Not a country: no shelf, whatever the US says.
    assert.deepEqual(ids("XX", compact), []);
    assert.deepEqual(ids("T1", compact), []);
  }
  // A fence on one floor country denies there only.
  s.db.exec("INSERT INTO cove_legal_fences VALUES('1342','CN','deny')");
  for (const compact of [false, true]) {
    assert.deepEqual(ids("CN", compact), []);
    assert.deepEqual(ids("SE", compact), [["1342", "USD"]]);
  }
  s.db.exec("DELETE FROM cove_legal_fences");
  // A fence on the country, or on the underlying US determination, denies.
  s.db.exec("INSERT INTO cove_legal_fences VALUES('1342','GB','deny')");
  for (const compact of [false, true]) {
    assert.deepEqual(ids("GB", compact), []);
    assert.deepEqual(ids("DE", compact), [["1342", "EUR"]]);
  }
  s.db.exec("DELETE FROM cove_legal_fences");
  s.db.exec("INSERT INTO cove_legal_fences VALUES('1342','US','deny')");
  for (const compact of [false, true]) assert.deepEqual(ids("DE", compact), []);
  s.db.exec("DELETE FROM cove_legal_fences");
  // A withdrawn market has no shelf; other markets are unaffected.
  s.db.exec("INSERT INTO cove_market_withdrawals VALUES('DE')");
  assert.deepEqual(ids("DE", true), []);
  assert.deepEqual(ids("GB", true), [["1342", "GBP"]]);
  // An owner clock change voids every result.
  s.db.exec("UPDATE cove_baseline_clock SET withdrawal_sequence=5");
  assert.deepEqual(ids("GB", true), []);
});

test("a page applies in bounded time against a production-sized store and skips unchanged titles", async () => {
  const s = storage();
  ext.createTerritoryExtensionSchema(s.sql);
  // Production holds ~78k titles across 21 extended countries (~1M rows).
  // Without a source index each title's replace scanned all of them while
  // holding the owner's single thread for ~25 s per page.
  const countries = shelf.EXTENDED_TERRITORIES;
  const insert = s.db.prepare("INSERT INTO cove_territory_extensions VALUES(?,?)");
  s.db.exec("BEGIN");
  for (let id = 100000; id < 148000; id++) for (const t of countries) insert.run(t, String(id));
  s.db.exec("COMMIT");
  const plan = s.db
    .prepare("EXPLAIN QUERY PLAN DELETE FROM cove_territory_extensions WHERE source_id=?")
    .all("1")
    .map((r) => r.detail)
    .join(" ");
  assert.match(plan, /USING (?:COVERING )?INDEX cove_territory_extensions_source/);
  const records = Array.from({ length: 200 }, (_, i) => ({
    sourceId: String(100000 + i),
    recordSha256: hash("e"),
    contributors: [person("Old Author", 1850)],
  }));
  const apply = (catalog) =>
    ext.applyTerritoryExtensions(
      s.sql,
      (fn) => s.transactionSync(fn),
      { catalogSha256: hash(catalog), records },
      at2026,
    );
  let started = performance.now();
  const first = await apply("c");
  assert.ok(performance.now() - started < 1500, "page took " + (performance.now() - started));
  assert.deepEqual([first.records, first.cleared, first.unchanged], [200, 200, 0]);
  // A newer catalog dump with the same title facts rewrites nothing.
  started = performance.now();
  const again = await apply("d");
  assert.ok(performance.now() - started < 1500);
  assert.deepEqual([again.records, again.cleared, again.unchanged], [200, 200, 200]);
  assert.equal(
    s.db.prepare("SELECT COUNT(*) n FROM cove_territory_extensions WHERE source_id='100000'").get()
      .n,
    countries.length + 1,
  );
});

test("each page reports its SQL billing units so the release can stop a runaway page", async () => {
  const s = storage();
  // Durable Object cursors carry rowsRead/rowsWritten; meter them here.
  let statements = 0;
  const metered = {
    exec(query, ...binds) {
      const cursor = s.sql.exec(query, ...binds);
      statements++;
      return { toArray: () => cursor.toArray(), rowsRead: 3, rowsWritten: 2 };
    },
  };
  const records = ["11", "12"].map((sourceId) => ({
    sourceId,
    recordSha256: hash("a"),
    contributors: [person("Old, Author", 1800)],
  }));
  ext.createTerritoryExtensionSchema(s.sql);
  const r = await ext.applyTerritoryExtensions(
    metered,
    (fn) => s.transactionSync(fn),
    { catalogSha256: hash("c"), records },
    at2026,
  );
  // Schema creation is not metered; every data statement is.
  const dataStatements = statements - 3;
  assert.ok(dataStatements > 2);
  assert.equal(r.rowsRead, dataStatements * 3);
  assert.equal(r.rowsWritten, dataStatements * 2);
});

test("per-title statements use indexes, never a scan that grows with the store", () => {
  const s = storage();
  ext.createTerritoryExtensionSchema(s.sql);
  const plan = (q) =>
    s.db
      .prepare("EXPLAIN QUERY PLAN " + q)
      .all("1")
      .map((r) => r.detail)
      .join(" | ");
  const del = plan("DELETE FROM cove_territory_extensions WHERE source_id=?");
  assert.match(del, /USING (COVERING )?INDEX cove_territory_extensions_source/, del);
  const facts = plan(
    "SELECT f.source_id,f.determination_sha256 FROM json_each(?) j JOIN cove_territory_extension_facts f ON f.source_id=j.value",
  );
  assert.match(facts, /SEARCH f USING PRIMARY KEY/, facts);
  assert.doesNotMatch(facts, /SCAN f\b/, facts);
});
