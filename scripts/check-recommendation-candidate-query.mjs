import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { transform } from "esbuild";

// Exercise the REAL production query builder against a synthetic legal fixture.
// No fixtures, SQL or generated rights permissions can reach production D1.
const source = fs.readFileSync("src/features/fore/recommendations.server.ts", "utf8");
const start = source.indexOf("type RankKey =");
const end = source.indexOf("\nfunction addFeature(", start);
assert.ok(start >= 0 && end > start, "Cannot locate production candidate selector");
const isolated = `const MAX_CANDIDATES = 500;
${source.slice(start, end).replace("async function activeCandidateIds", "export async function activeCandidateIds")}`;
const compiled = await transform(isolated, { loader: "ts", format: "esm", target: "es2022" });
const { activeCandidateIds } = await import(
  "data:text/javascript;base64," + Buffer.from(compiled.code).toString("base64")
);

const sql = new DatabaseSync(":memory:");
sql.exec(`
  CREATE TABLE products (id TEXT PRIMARY KEY,edition_id TEXT,storefront_status TEXT,source_name TEXT,updated_at TEXT);
  CREATE TABLE editions (id TEXT PRIMARY KEY,release_status TEXT);
  CREATE TABLE recommendation_item_metrics (product_id TEXT PRIMARY KEY,trend_score REAL NOT NULL,popularity_score REAL NOT NULL);
  CREATE TABLE recommendation_regional_item_metrics (territory_code TEXT,product_id TEXT,trend_score REAL NOT NULL,popularity_score REAL NOT NULL,PRIMARY KEY(territory_code,product_id));
  CREATE TABLE catalog_search_documents (product_id TEXT PRIMARY KEY,sales_velocity REAL NOT NULL DEFAULT 0,download_count INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE rights_grants (id TEXT PRIMARY KEY,edition_id TEXT,sales_channel TEXT,status TEXT);
  CREATE TABLE rights_grant_territories (grant_id TEXT,territory_code TEXT);
  CREATE INDEX test_products_edition ON products(edition_id);
  CREATE INDEX test_rights_grants_edition ON rights_grants(edition_id,sales_channel,status);
  CREATE INDEX test_rights_territory ON rights_grant_territories(territory_code,grant_id);
  -- the production indexes the ranked walk relies on
  CREATE INDEX idx_rec_metrics_trend ON recommendation_item_metrics(trend_score DESC,popularity_score DESC);
  CREATE INDEX idx_recommendation_regional_rank ON recommendation_regional_item_metrics(territory_code,trend_score DESC,popularity_score DESC);
  CREATE INDEX idx_search_recommendation_rank ON catalog_search_documents(sales_velocity DESC,download_count DESC);
  CREATE VIEW retail_product_availability_rows AS
    SELECT p.id product_id,rgt.territory_code FROM products p
    JOIN rights_grants rg ON rg.edition_id=p.edition_id
    JOIN rights_grant_territories rgt ON rgt.grant_id=rg.id
    WHERE rg.sales_channel='retail' AND rg.status='active';
  CREATE VIEW retail_product_availability AS
    SELECT DISTINCT product_id,territory_code FROM retail_product_availability_rows;
`);
const putProduct = sql.prepare("INSERT INTO products VALUES (?,?,?,'gutenberg',?)");
const putEdition = sql.prepare("INSERT INTO editions VALUES (?,'available')");
const putMetric = sql.prepare("INSERT INTO recommendation_item_metrics VALUES (?,?,?)");
const putRegional = sql.prepare(
  "INSERT INTO recommendation_regional_item_metrics VALUES (?,?,?,?)",
);
const putSearch = sql.prepare("INSERT INTO catalog_search_documents VALUES (?,?,?)");
const putGrant = sql.prepare("INSERT INTO rights_grants VALUES (?,?,'retail',?)");
const putTerritory = sql.prepare("INSERT INTO rights_grant_territories VALUES (?,?)");
for (let i = 1; i <= 3200; i++) {
  const id = "book-" + String(i).padStart(4, "0");
  // Many identical timestamps, so tie-breaks fall through to updated_at and id.
  putProduct.run(
    id,
    id,
    i % 97 === 0 ? "draft" : "active",
    `2026-10-${String(10 + (i % 7)).padStart(2, "0")}`,
  );
  putEdition.run(id);
  // Three sources a book can rank by, interleaved and full of ties:
  if (i <= 1160) putMetric.run(id, 1200 - i, (i * 7) % 13);
  if (i % 5 === 0 || i > 1160)
    putSearch.run(id, i % 11 === 0 ? 300 - (i % 300) : 0, Math.floor((4000 - i) / 40));
  if (i % 37 === 0) putRegional.run("US", id, 900 - (i % 600), i % 3);
  // Revoked US candidates near the top must stay ineligible.
  const status = i <= 3 || i === 1166 ? "revoked" : "active";
  putGrant.run("grant-" + id, id, status);
  putTerritory.run("grant-" + id, "US");
  if (i >= 1120 && i < 1160) putTerritory.run("grant-" + id, "CA");
}
const reference = sql.prepare(`
SELECT p.id FROM products p JOIN editions e ON e.id=p.edition_id
LEFT JOIN recommendation_item_metrics m ON m.product_id=p.id
LEFT JOIN recommendation_regional_item_metrics rm ON rm.product_id=p.id AND rm.territory_code=upper(?)
LEFT JOIN catalog_search_documents d ON d.product_id=p.id
WHERE p.storefront_status='active' AND e.release_status IN ('available','preorder')
 AND p.source_name<>'upload'
 AND EXISTS (SELECT 1 FROM retail_product_availability rpa
             WHERE rpa.product_id=p.id AND rpa.territory_code=upper(?))
ORDER BY COALESCE(rm.trend_score,m.trend_score,d.sales_velocity,0) DESC,
         COALESCE(rm.popularity_score,m.popularity_score,d.download_count,0) DESC,
         p.updated_at DESC,p.id ASC LIMIT ?
`);
const LARGE =
  /^SCAN (?:TABLE )?(products|p|editions|e|catalog_search_documents|d|recommendation_item_metrics|recommendation_regional_item_metrics|rights_grant_territories|rights_grants|rg|rgt)\b(?!.*USING)/;
function adapter(calls) {
  return {
    prepare(statement) {
      return {
        bind(...params) {
          assert.ok(params.length <= 100, "Candidate query exceeds D1's 100 bound-parameter limit");
          const record = () => {
            calls.push(statement);
            for (const row of sql.prepare("EXPLAIN QUERY PLAN " + statement).all(...params))
              assert.ok(!LARGE.test(String(row.detail)), `Full scan: ${row.detail}\n${statement}`);
          };
          return {
            async all() {
              record();
              return { results: sql.prepare(statement).all(...params) };
            },
            async first() {
              record();
              return sql.prepare(statement).get(...params);
            },
          };
        },
      };
    },
  };
}
for (const territory of ["US", "CA", "GB"]) {
  for (const limit of [0, 5, 50, 99, 100, 160, 450, 500]) {
    const calls = [];
    const actual = await activeCandidateIds(adapter(calls), territory, limit);
    const expected = reference.all(territory, territory, Math.min(500, limit)).map((row) => row.id);
    assert.deepEqual(actual, expected, `Exact sorted live rights differ for ${territory}/${limit}`);
    if (limit === 0) assert.equal(calls.length, 0, "Empty request must not call D1");
    if ((territory === "CA" || territory === "GB") && limit)
      assert.equal(calls.length, 2, "Sparse markets use the bounded grant-seeded query");
    if (territory === "US" && limit)
      assert.ok(calls.length <= 24, `Large market stays bounded (${calls.length} statements)`);
  }
}
assert.ok(
  !(await activeCandidateIds(adapter([]), "US", 500)).some((id) =>
    /book-000[123]$|book-1166/.test(id),
  ),
);

// Every book near the top unavailable: bounded best effort, never a scan.
sql.exec("UPDATE rights_grants SET status='revoked' WHERE edition_id<'book-3000'");
const sparseTop = await activeCandidateIds(adapter([]), "US", 50);
assert.deepEqual(
  sparseTop,
  reference.all("US", "US", 50).map((row) => row.id),
);
sql.exec(
  "UPDATE rights_grants SET status='active' WHERE id NOT IN ('grant-book-0001','grant-book-0002','grant-book-0003','grant-book-1166')",
);

assert.match(source.slice(start, end), /retail_product_availability_rows/);
assert.match(source.slice(start, end), /rights_grant_territories/);
assert.match(source.slice(start, end), /grantCount\?\.grant_count/);
assert.doesNotMatch(source.slice(start, end), /WITH ranked AS MATERIALIZED/);
console.log(
  "Recommendation candidates: exact live-rights ranking across US/CA/GB from bounded index walks (interleaved sources, page-edge ties, revocations, sparse markets, empty requests), no full scans: PASS",
);
