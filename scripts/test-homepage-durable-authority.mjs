import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { test } from "node:test";

const built = await build({
  stdin: {
    contents: `
      export { recoveryHomepageCatalog, quarantineCatalogResponse } from "./src/storefront-strangler/production-quarantine-metadata.ts";
      export { recoveryFreeRows, recoveryCatalogFromRows } from "./src/storefront-strangler/production-existing-free-recovery.ts";
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const { recoveryHomepageCatalog, quarantineCatalogResponse, recoveryFreeRows, recoveryCatalogFromRows } =
  await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64"));

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE products(id TEXT PRIMARY KEY,public_id,source_name,format,storefront_status,edition_id,source_external_id);
    CREATE TABLE editions(id TEXT PRIMARY KEY,public_id,title,language,release_status,publisher_id,drm_status);
    CREATE TABLE publishers(id PRIMARY KEY);
    CREATE TABLE digital_assets(id TEXT PRIMARY KEY,edition_id,kind,current_version_id,downloadable,drm_status);
    CREATE TABLE asset_versions(id TEXT PRIMARY KEY,asset_id,source_url,object_key,sha256,version_number);
    CREATE TABLE edition_contributors(edition_id,contributor_id,role);
    CREATE TABLE contributors(id,name);
    CREATE TABLE catalog_search_documents(product_id TEXT PRIMARY KEY,availability,suppressed,fore_bestseller_score,external_book_id);
    CREATE INDEX idx_search_popular_stable ON catalog_search_documents(fore_bestseller_score DESC,external_book_id);
    CREATE TABLE gutenberg_source_cache(id TEXT PRIMARY KEY,source_id,source_item_id,rights_status,commercial_use_status,ingest_status,copyright,canonicalization_version,rights_evidence_id,rights_territories_json);
    CREATE TABLE rights_grants(id TEXT PRIMARY KEY,edition_id,status,decision,license_type,source,format,sales_channel,contract_id,contract_version_id,drm_requirement,starts_at,ends_at,source_evidence_id);
    CREATE TABLE rights_grant_territories(grant_id,territory_code);
    CREATE TABLE gutenberg_rights_evidence(id TEXT PRIMARY KEY,cache_id,source_id,source_item_id,status,determination,territory_code);
    CREATE TABLE storefront_markets(country_code PRIMARY KEY,default_currency,market_status);
    CREATE TABLE offers(product_id,active,sales_channel,offer_type,amount_minor,starts_at,ends_at);
    INSERT INTO storefront_markets VALUES('US','USD','active'),('AU','AUD','active');
    CREATE TABLE cove_baseline_clock(singleton,owner_epoch,withdrawal_sequence);
    INSERT INTO cove_baseline_clock VALUES(1,1,0);
    CREATE TABLE cove_baseline_head(singleton,generation);
    INSERT INTO cove_baseline_head VALUES(1,1);
    CREATE TABLE cove_baseline_generations(generation);
    INSERT INTO cove_baseline_generations VALUES(1);
    CREATE TABLE cove_market_withdrawals(territory);
    CREATE TABLE cove_legal_fences(source_id,territory,verdict);
    CREATE TABLE cove_publication_commands(product_id,state);
    CREATE TABLE cove_commercial_subject_denials(subject_kind,subject_id);
    CREATE TABLE cove_commercial_authority(product_id,verdict);
  `);
  for (const territory of ["US", "AU"]) {
    const source = territory === "US" ? "pg_us" : "pg_au";
    const currency = territory === "US" ? "USD" : "AUD";
    assert.ok(currency);
    for (let index = 1; index <= 26; index++) {
      const id = territory === "US" ? String(index) : "pgau_" + index;
      const product = "prd_gutenberg_" + id;
      const edition = "ed_gutenberg_" + id;
      const evidence = "ev_" + id;
      const grant = "grant_" + id;
      db.prepare("INSERT INTO products VALUES(?,?,'gutenberg','ebook','active',?,?)").run(
        product, "public_" + id, edition, id,
      );
      db.prepare("INSERT INTO editions VALUES(?,NULL,?,'en','available',NULL,'none')").run(
        edition, "Book " + id,
      );
      db.prepare("INSERT INTO catalog_search_documents VALUES(?,'available',0,?,?)").run(
        product, 27 - index, id,
      );
      db.prepare("INSERT INTO gutenberg_source_cache VALUES(?,?,?,'public-domain','approved','active',0,'regional-gutenberg-v2',?,?)").run(
        id, source, id, evidence, JSON.stringify([territory]),
      );
      db.prepare("INSERT INTO gutenberg_rights_evidence VALUES(?,?,?,?,'approved','public-domain',?)").run(
        evidence, id, source, id, territory,
      );
      db.prepare("INSERT INTO rights_grants VALUES(?,?,'active','allow','public-domain',?,'ebook','retail',NULL,NULL,'none',NULL,NULL,?)").run(
        grant, edition, "gutenberg-" + source + "-public-domain", evidence,
      );
      db.prepare("INSERT INTO rights_grant_territories VALUES(?,?)").run(grant, territory);
      db.prepare("INSERT INTO digital_assets VALUES(?,?,'epub',?,1,'none')").run(
        "asset_" + id, edition, "version_" + id,
      );
      db.prepare("INSERT INTO asset_versions VALUES(?,?,NULL,?,?,1)").run(
        "version_" + id, "asset_" + id, "epubs/" + id + ".epub", "a".repeat(64),
      );
      db.prepare("INSERT INTO offers VALUES(?,1,'retail','public-domain',0,NULL,NULL)").run(product);
    }
  }
  let batches = 0;
  let reads = 0;
  let invalidReceipt = false;
  let afterBatch = () => {};
  function prepare(query, args = []) {
    const statement = db.prepare(query);
    return {
      bind: (...values) => prepare(query, values),
      all: async () => {
        reads++;
        return execute();
      },
      execute,
    };
    function execute() {
      return {
        success: true,
        results: statement.all(...args),
        meta: { served_by_primary: !invalidReceipt, changes: 0, rows_written: 0 },
      };
    }
  }
  const primary = {
    prepare,
    withSession(mode) {
      assert.equal(mode, "first-primary");
      return {
        prepare,
        async batch(statements) {
          batches++;
          assert.equal(statements.length, 2);
          db.exec("BEGIN");
          let result;
          try {
            result = statements.map((statement) => statement.execute());
            db.exec("COMMIT");
          } catch (error) {
            db.exec("ROLLBACK");
            throw error;
          }
          afterBatch();
          return result;
        },
      };
    },
  };
  const sql = { exec: (query, ...args) => ({ toArray: () => db.prepare(query).all(...args) }) };
  return {
    db,
    primary,
    sql,
    counts: () => ({ batches, reads }),
    setInvalidReceipt: (value) => { invalidReceipt = value; },
    setAfterBatch: (fn) => { afterBatch = fn; },
  };
}

test("one primary batch preserves exact old first-page authorization, US and AU", async () => {
  const f = fixture();
  try {
    // Exercise independent primary and durable negative predicates.
    f.db.exec(`
      INSERT INTO cove_legal_fences VALUES('1','*','deny');
      INSERT INTO cove_publication_commands VALUES('prd_gutenberg_2','pending');
      INSERT INTO cove_commercial_subject_denials VALUES('grant','grant_3');
      INSERT INTO cove_commercial_authority VALUES('prd_gutenberg_4','deny');
      UPDATE rights_grants SET decision='deny' WHERE id='grant_5';
      UPDATE offers SET amount_minor=100 WHERE product_id='prd_gutenberg_6';
      UPDATE gutenberg_rights_evidence SET status='revoked' WHERE id='ev_7';
      UPDATE asset_versions SET sha256='wrong' WHERE id='version_8';
      UPDATE asset_versions SET object_key=NULL,sha256=NULL,source_url='https://www.gutenberg.org/ebooks/9.epub3.images' WHERE id='version_9';
    `);
    for (const territory of ["US", "AU"]) {
      const request = new Request(
        "https://owner.internal/api/fore/catalog?search=&sort=popular&page=1&limit=24",
        { headers: { "x-cove-client-country": territory } },
      );
      const env = { PRIMARY_DB: f.primary };
      const metadata = await (await quarantineCatalogResponse(request, f.primary, true)).json();
      const ids = metadata.results.map((book) => "prd_gutenberg_" + book.sourceExternalId);
      const expected = await (
        recoveryCatalogFromRows(metadata, await recoveryFreeRows(env, f.sql, { territory, ids }))
      ).json();
      const before = f.counts();
      const actual = await (await recoveryHomepageCatalog(env, f.sql, { territory })).json();
      assert.deepEqual(actual, expected);
      assert.equal(actual.results.length, 24);
      assert.deepEqual(f.counts(), { batches: before.batches + 1, reads: before.reads });
      assert.equal(actual.count, 25);
      if (territory === "US") {
        assert.equal(actual.results.filter((book) => book.offer).length, 16);
        assert.equal(actual.results.find((book) => book.sourceExternalId === "9").readingAvailability.state, "on-demand");
      } else {
        assert.equal(actual.results.filter((book) => book.offer?.currency === "AUD").length, 24);
      }
    }
  } finally {
    f.db.close();
  }
});

test("withdrawal, epoch drift, malformed scope and invalid primary receipt fail closed", async () => {
  const f = fixture();
  try {
    const env = { PRIMARY_DB: f.primary };
    const read = async () => (await recoveryHomepageCatalog(env, f.sql, { territory: "US" })).json();
    f.setAfterBatch(() => f.db.exec("UPDATE cove_baseline_clock SET withdrawal_sequence=1"));
    assert.ok((await read()).results.every((book) => !book.offer));
    f.setAfterBatch(() => {});
    f.db.exec("INSERT INTO cove_market_withdrawals VALUES('US')");
    const before = f.counts();
    assert.ok((await read()).results.every((book) => !book.offer));
    assert.deepEqual(f.counts(), { batches: before.batches, reads: before.reads + 1 });
    f.db.exec("DELETE FROM cove_market_withdrawals");
    f.setInvalidReceipt(true);
    await assert.rejects(read, /primary_unverified/);
    await assert.rejects(
      recoveryHomepageCatalog(env, f.sql, { territory: "US", ids: ["prd_gutenberg_1"] }),
      /scope_invalid/,
    );
  } finally {
    f.db.close();
  }
});
