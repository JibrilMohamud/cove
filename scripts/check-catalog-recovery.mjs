import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const bundle = await build({
  entryPoints: ["src/storefront-strangler/production-quarantine-metadata.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { quarantineCatalogResponse } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const db = new DatabaseSync(":memory:");
db.exec(`
CREATE TABLE products(id TEXT PRIMARY KEY,public_id,source_name,format,storefront_status,edition_id,source_external_id);
CREATE TABLE editions(id PRIMARY KEY, public_id,title,language,release_status,publisher_id);
CREATE TABLE publishers(id PRIMARY KEY);
CREATE TABLE digital_assets(edition_id,kind,current_version_id);
CREATE TABLE asset_versions(id,source_url);
CREATE TABLE edition_contributors(edition_id,contributor_id,role);
CREATE TABLE contributors(id,name);
CREATE TABLE catalog_search_documents(product_id TEXT PRIMARY KEY, availability,suppressed,fore_bestseller_score,external_book_id);
CREATE INDEX idx_search_popular_stable ON catalog_search_documents(fore_bestseller_score DESC,external_book_id);
WITH RECURSIVE seq(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM seq WHERE x<24003)
INSERT INTO products SELECT 'prd_gutenberg_'||x, 'p'||x, 'gutenberg','ebook','active',x,x FROM seq;
INSERT INTO editions SELECT edition_id,NULL,'Title '||edition_id,'en','available',NULL FROM products;
INSERT INTO catalog_search_documents SELECT id,'available',edition_id=24003,0,edition_id FROM products;
`);
let totals = 0;
const adapter = {
  prepare(sql) {
    const stmt = db.prepare(sql);
    return {
      bind(...args) {
        return {
          all: () => ({ results: stmt.all(...args) }),
          first() {
            totals++;
            return stmt.get(...args);
          },
        };
      },
    };
  },
};
const get = (page, preview = false, country = "US") =>
  quarantineCatalogResponse(
    new Request("https://fixture.invalid/api/fore/catalog?page=" + page, {
      headers: { "x-cove-client-country": country },
    }),
    adapter,
    preview,
  );
assert.equal((await (await get(1, true)).json()).countPending, true);
const deferred = await (await get("2&deferCount=1")).json();
assert.equal(deferred.countPending, true);
assert.equal(deferred.results.length, 24);
assert.equal(deferred.results[0].id, "p25");
assert.ok(!deferred.next.includes("deferCount"));
assert.equal(totals, 0);
for (const page of [1, 2, 501, 1000, 1001, 1002]) {
  const body = await (await get(page)).json();
  assert.equal(body.count, 24002);
  assert.equal(body.countPending, false);
  assert.equal(!!body.next, page <= 1000);
  if (page <= 1001) assert.equal(body.results[0].id, "p" + ((page - 1) * 24 + 1));
}
assert.equal((await get(5000)).status, 400);
assert.equal((await (await get(1, false, "DE")).json()).count, 0);
const thin = readFileSync("src/storefront-strangler/experience.ts", "utf8");
assert.ok(thin.includes('"/?page=2"'));
assert.doesNotMatch(thin, /"\/store[?"]/);
assert.match(readFileSync("src/routes/store.tsx", "utf8"), /search:\s*true/);
console.log(
  "PASS catalog recovery, bounded deep pages, exact counts, market isolation and navigation",
);
