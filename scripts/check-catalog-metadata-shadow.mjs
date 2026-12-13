import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readShadowPopular } from "./release/catalog-shadow-reader.mjs";
import probe from "./release/catalog-shadow-placement-probe.mjs";
import { projectCatalogRow, runCatalogShadow } from "./release/catalog-metadata-shadow.mjs";

function fixture() {
  const target = new DatabaseSync(":memory:");
  target.exec(readFileSync("infra/publication-source/0002_catalog_metadata_shadow.sql", "utf8"));
  const source = new DatabaseSync(":memory:");
  source.exec(`
    CREATE TABLE products(id TEXT PRIMARY KEY,public_id,source_name,format,storefront_status,edition_id,source_external_id);
    CREATE TABLE editions(id PRIMARY KEY,public_id,title,language,release_status);
    CREATE TABLE catalog_search_documents(product_id PRIMARY KEY,suppressed,availability,fore_bestseller_score,external_book_id);
    CREATE TABLE digital_assets(edition_id,kind,current_version_id);
    CREATE TABLE asset_versions(id,source_url);
    CREATE TABLE edition_contributors(edition_id,contributor_id,role);
    CREATE TABLE contributors(id,name);
    INSERT INTO products VALUES
      ('prd_gutenberg_1','public-1','gutenberg','ebook','active','ed_gutenberg_1','1'),
      ('prd_gutenberg_2','public-2','gutenberg','ebook','active','ed_gutenberg_2','2'),
      ('prd_gutenberg_3','public-3','gutenberg','ebook','inactive','ed_gutenberg_3','3'),
      ('prd_gutenberg_pgau_a','public-a','gutenberg','ebook','active','ed_au','pgau_a');
    INSERT INTO editions SELECT edition_id,NULL,'Title '||source_external_id,'en','available' FROM products;
    INSERT INTO catalog_search_documents SELECT id,0,'available',0,source_external_id FROM products;
    INSERT INTO digital_assets VALUES ('ed_gutenberg_1','cover','cover1'),('ed_gutenberg_2','cover','cover2');
    INSERT INTO asset_versions VALUES ('cover1','https://www.gutenberg.org/cache/epub/1/pg1.cover.medium.jpg'),('cover2','https://private.invalid/epub');
    INSERT INTO contributors VALUES ('a','Author');
    INSERT INTO edition_contributors VALUES ('ed_gutenberg_1','a','author');
  `);
  target
    .prepare(
      "INSERT INTO cove_catalog_shadow_progress(generation,state,created_at) VALUES(?,'building',?)",
    )
    .run("test", 1);
  const request = async ({ path, body }) => {
    const db = path.includes("4bd657ac-8789-403e-a28c-93aba8d0a989") ? source : target;
    const one = ({ sql, params = [] }) => {
      const s = db.prepare(sql);
      if (/^SELECT/i.test(sql)) return { success: true, results: s.all(...params), meta: {} };
      const r = s.run(...params);
      return { success: true, results: [], meta: { changes: Number(r.changes) } };
    };
    if (!body.batch) return { success: true, result: [one(body)] };
    db.exec("BEGIN");
    try {
      const result = body.batch.map(one);
      db.exec("COMMIT");
      return { success: true, result };
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  };
  const args = {
    account: "fixture",
    source: "4bd657ac-8789-403e-a28c-93aba8d0a989",
    target: "55b6f6b1-472b-4697-a78d-6dadd1fe49bd",
    generation: "test",
    pages: 1,
  };
  const db = {
    prepare(sql) {
      const s = target.prepare(sql);
      return {
        bind(...p) {
          return {
            async all() {
              return { results: s.all(...p) };
            },
            async first() {
              return s.get(...p) ?? null;
            },
          };
        },
      };
    },
  };
  return { source, target, request, args, db };
}

test("resumable copy, exact verification, no unverified or authorizing data", async () => {
  const f = fixture();
  await assert.rejects(readShadowPopular(f.db, "test", "US", 1, 60), /shadow_not_verified/);
  const copy = () => runCatalogShadow(f.request, { ...f.args, mode: "copy" });
  const verify = () => runCatalogShadow(f.request, { ...f.args, mode: "verify" });
  assert.equal((await copy()).state.copied_rows, 4);
  assert.equal((await copy()).state.state, "copied");
  assert.equal((await copy()).pages.length, 0);
  assert.equal((await verify()).state.verified_rows, 4);
  assert.equal((await verify()).state.state, "verified");
  const result = await readShadowPopular(f.db, "test", "US", 1, 1);
  assert.equal(result.count, 2);
  assert.equal(result.next, 2);
  assert.equal(result.results[0].productId, "prd_gutenberg_1");
  assert.equal(result.results[0].authors[0].name, "Author");
  assert.ok(result.results[0].formats["image/jpeg"]);
  const second = await readShadowPopular(f.db, "test", "US", 2, 1);
  assert.deepEqual(second.results[0].formats, {});
  assert.equal(second.next, null);
  assert.equal(second.results[0].downloadable, false);
  assert.equal(second.results[0].readingAvailability.state, "unavailable");
  assert.ok(!("offer" in second.results[0]));
  assert.equal((await readShadowPopular(f.db, "test", "AU", 1, 60)).count, 1);
  assert.equal((await readShadowPopular(f.db, "test", "US", 3, 1)).results.length, 0);
  await assert.rejects(readShadowPopular(f.db, "test", "US", 0, 60), /shadow_invalid_request/);
  await assert.rejects(readShadowPopular(f.db, "test", "GB", 1, 60), /shadow_invalid_request/);
  assert.equal((await probe.fetch(new Request("https://fixture.invalid/bench"), {})).status, 401);
  const token = "a".repeat(64);
  const env = { PROBE_TOKEN: token, SHADOW: f.db, GENERATION: "test" };
  const response = await probe.fetch(
    new Request("https://fixture.invalid/bench", { headers: { authorization: "Bearer " + token } }),
    env,
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.count, 2);
  assert.match(body.digest, /^[a-f0-9]{64}$/);
  assert.ok(!("results" in body));
});

test("changed source during capture fails verification without publishing", async () => {
  const f = fixture();
  await runCatalogShadow(f.request, { ...f.args, mode: "copy", pages: 2 });
  f.source.exec("UPDATE editions SET title='changed' WHERE id='ed_gutenberg_1'");
  await assert.rejects(
    runCatalogShadow(f.request, { ...f.args, mode: "verify" }),
    /catalog_shadow_row_parity_failed/,
  );
  await assert.rejects(readShadowPopular(f.db, "test", "US", 1, 60), /shadow_not_verified/);
});

test("closed projection excludes arbitrary source capability fields", () => {
  const row = {
    source_rowid: 1,
    product_id: "prd_gutenberg_1",
    market: "US",
    title: "Title",
    language: "en",
    fore_bestseller_score: 0,
    source_external_id: "1",
    edition_id: "ed_gutenberg_1",
    storefront_status: "active",
    suppressed: 0,
    availability: "available",
    release_status: "available",
    authors_json: '["Author"]',
    offer: { type: "paid" },
    object_key: "private",
  };
  const data = projectCatalogRow(row);
  assert.ok(!("offer" in data));
  assert.ok(!("object_key" in data));
  assert.equal(data.visible, 1);
});
