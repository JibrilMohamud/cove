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
const {
  recoveryHomepageCatalog,
  quarantineCatalogResponse,
  recoveryFreeRows,
  recoveryCatalogFromRows,
} = await import(
  "data:text/javascript;base64," + Buffer.from(built.outputFiles[0].contents).toString("base64")
);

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
    for (let index = 1; index <= 26; index++) {
      const id = territory === "US" ? String(index) : "pgau_" + index;
      const product = "prd_gutenberg_" + id;
      const edition = "ed_gutenberg_" + id;
      const evidence = "ev_" + id;
      const grant = "grant_" + id;
      db.exec(`
        INSERT INTO products VALUES('${product}','public_${id}','gutenberg','ebook','active','${edition}','${id}');
        INSERT INTO editions VALUES('${edition}',NULL,'Book ${id}','en','available',NULL,'none');
        INSERT INTO catalog_search_documents VALUES('${product}','available',0,${27 - index},'${id}');
        INSERT INTO gutenberg_source_cache VALUES('${id}','${source}','${id}','public-domain','approved','active',0,'regional-gutenberg-v2','${evidence}','["${territory}"]');
        INSERT INTO gutenberg_rights_evidence VALUES('${evidence}','${id}','${source}','${id}','approved','public-domain','${territory}');
        INSERT INTO rights_grants VALUES('${grant}','${edition}','active','allow','public-domain','gutenberg-${source}-public-domain','ebook','retail',NULL,NULL,'none',NULL,NULL,'${evidence}');
        INSERT INTO rights_grant_territories VALUES('${grant}','${territory}');
        INSERT INTO digital_assets VALUES('asset_${id}','${edition}','epub','version_${id}',1,'none');
        INSERT INTO asset_versions VALUES('version_${id}','asset_${id}',NULL,'epubs/${id}.epub','${"a".repeat(64)}',1);
        INSERT INTO offers VALUES('${product}',1,'retail','public-domain',0,NULL,NULL);
      `);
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
          assert.ok([2, 3].includes(statements.length));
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
    setInvalidReceipt: (value) => {
      invalidReceipt = value;
    },
    setAfterBatch: (fn) => {
      afterBatch = fn;
    },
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
      const expected = await recoveryCatalogFromRows(
        metadata,
        await recoveryFreeRows(env, f.sql, { territory, ids }),
      ).json();
      const before = f.counts();
      const actual = await (await recoveryHomepageCatalog(env, f.sql, { territory })).json();
      assert.deepEqual(actual, expected);
      assert.equal(actual.results.length, 24);
      assert.deepEqual(f.counts(), { batches: before.batches + 1, reads: before.reads });
      assert.equal(actual.count, 25);
      if (territory === "US") {
        assert.equal(actual.results.filter((book) => book.offer).length, 16);
        assert.equal(
          actual.results.find((book) => book.sourceExternalId === "9").readingAvailability.state,
          "on-demand",
        );
      } else {
        assert.equal(actual.results.filter((book) => book.offer?.currency === "AUD").length, 24);
      }
    }
  } finally {
    f.db.close();
  }
});

test("withdrawal, epoch drift, invalid scope and primary receipt fail closed", async () => {
  const f = fixture();
  try {
    const env = { PRIMARY_DB: f.primary };
    const read = async () =>
      (await recoveryHomepageCatalog(env, f.sql, { territory: "US" })).json();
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

test("revision-bound metadata hit checks live rights; suppression and ordering drift miss", async () => {
  const f = fixture();
  try {
    f.db.exec(`
      CREATE TABLE cove_query_revision(singleton PRIMARY KEY,epoch,revision);
      INSERT INTO cove_query_revision VALUES(1,'${"a".repeat(32)}',0);
      CREATE TRIGGER fixture_title AFTER UPDATE ON editions BEGIN UPDATE cove_query_revision SET revision=revision+1; END;
      CREATE TRIGGER fixture_suppression AFTER UPDATE ON catalog_search_documents BEGIN UPDATE cove_query_revision SET revision=revision+1; END;
    `);
    const env = {
      PRIMARY_DB: f.primary,
      CATALOG_QUERY_DB: {},
      COVE_CATALOG_QUERY_DB_ID: "bbcc3141-9d92-4799-b30d-9b99d6e5529d",
    };
    const read = async () =>
      (await recoveryHomepageCatalog(env, f.sql, { territory: "US" })).json();
    const first = await read();
    assert.equal(first.results.filter((x) => x.offer).length, 24);
    const before = f.counts();
    assert.deepEqual(await read(), first);
    assert.deepEqual(f.counts(), { batches: before.batches + 1, reads: before.reads });
    // Rights change with no metadata revision. A cached positive cannot survive.
    f.db.exec("INSERT INTO cove_legal_fences VALUES('1','*','deny')");
    const denied = await read();
    assert.equal(denied.results.find((x) => x.sourceExternalId === "1").offer, undefined);
    f.db.exec("UPDATE rights_grants SET decision='deny' WHERE id='grant_2'");
    assert.equal((await read()).results.find((x) => x.sourceExternalId === "2").offer, undefined);
    // Current catalog suppression changes the generation and must remove
    // the old metadata, not merely its availability.
    const beforeChange = f.counts();
    f.db.exec(
      "UPDATE catalog_search_documents SET suppressed=1 WHERE product_id='prd_gutenberg_3'",
    );
    const changed = await read();
    assert.ok(changed.results.every((x) => x.sourceExternalId !== "3"));
    assert.equal(changed.results.length, 24);
    assert.equal(f.counts().batches, beforeChange.batches + 2);
    // A changed epoch/withdrawal sequence during a warm primary batch denies.
    f.setAfterBatch(() => f.db.exec("UPDATE cove_baseline_clock SET withdrawal_sequence=1"));
    assert.ok((await read()).results.every((x) => !x.offer));
    f.setAfterBatch(() => {});
    f.setInvalidReceipt(true);
    await assert.rejects(read, /primary_unverified/);
  } finally {
    f.db.close();
  }
});
