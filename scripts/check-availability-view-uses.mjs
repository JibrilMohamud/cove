// Application SQL must not read the DISTINCT retail_product_availability view.
// SQLite cannot push filters into a DISTINCT view, so any filtered read builds
// the whole view first (~650k rows in production). retail_product_availability_rows
// has the same rows and is filtered by index. Also checks the query plans of
// the rewritten statements in a local SQLite with the production view shapes.
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const BARE_VIEW = /\bretail_product_availability\b(?!_)/;
const offenders = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx|mjs|js)$/.test(name) && !/\.(test|spec)\./.test(name))
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          // Prose in comments may name the view to explain why it is avoided.
          const code = line.replace(/\/\/.*$/, "");
          if (BARE_VIEW.test(code) && !/^\s*\*/.test(line)) offenders.push(path + ":" + (i + 1));
        });
  }
}
walk("src");
assert.deepEqual(offenders, [], "Use retail_product_availability_rows, not the DISTINCT view");

// The six statements that used the view, as now written, against the view
// definitions: every plan must avoid building the DISTINCT view.
const db = new DatabaseSync(":memory:");
db.exec(`
  CREATE TABLE products(id TEXT PRIMARY KEY, edition_id TEXT, storefront_status TEXT, updated_at TEXT);
  CREATE TABLE offers(id TEXT PRIMARY KEY, product_id TEXT, active INTEGER);
  CREATE INDEX offers_product ON offers(product_id, active);
  CREATE TABLE rights_grant_territories(rights_grant_id TEXT, territory_code TEXT, edition_id TEXT, product_id TEXT, format TEXT);
  CREATE INDEX rgt_product ON rights_grant_territories(product_id, territory_code);
  CREATE INDEX rgt_territory ON rights_grant_territories(territory_code, product_id);
  CREATE TABLE merch_collection_items(collection_id TEXT, product_id TEXT, position INTEGER);
  CREATE VIEW retail_product_availability_rows AS
    SELECT product_id, edition_id, territory_code, format, rights_grant_id FROM rights_grant_territories;
  CREATE VIEW retail_product_availability AS
    SELECT DISTINCT product_id, edition_id, territory_code, format, rights_grant_id FROM retail_product_availability_rows;
`);
const statements = [
  "SELECT COUNT(*) count FROM (SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.territory_code=? LIMIT 1000)",
  "SELECT p.id FROM products p JOIN offers o ON o.product_id=p.id AND o.active=1 WHERE p.storefront_status='active' AND EXISTS(SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id AND rpa.territory_code=?) ORDER BY p.updated_at DESC LIMIT 1",
  "SELECT DISTINCT product_id FROM retail_product_availability_rows WHERE territory_code=upper(?) AND product_id IN (?,?,?)",
  "SELECT p.id,(SELECT json_group_array(DISTINCT rpa.territory_code) FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id) territories_json FROM products p WHERE p.id IN (?,?)",
  "SELECT mci.product_id FROM merch_collection_items mci WHERE mci.collection_id=? AND EXISTS(SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.product_id=mci.product_id AND rpa.territory_code=upper(?))",
  "SELECT 1 ok FROM retail_product_availability_rows WHERE product_id=? AND territory_code=upper(?) LIMIT 1",
];
const sources = [
  "src/features/fore/operations.server.ts",
  "src/features/fore/search.server.ts",
  "src/features/fore/merchandising.server.ts",
]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
// A view build shows as CO-ROUTINE/MATERIALIZE of the view or its alias. A
// "(subquery-N)" co-routine is the capped LIMIT 1000 count, bounded by design.
const planOf = (sql) =>
  db
    .prepare("EXPLAIN QUERY PLAN " + sql)
    .all()
    .map((row) => row.detail);
const buildsView = (plan) =>
  plan.some((d) => /^(CO-ROUTINE|MATERIALIZE) (?!\(subquery-\d+\))/.test(d));
// Negative controls: the statements as they were must be flagged.
for (const old of [
  "SELECT COUNT(*) count FROM retail_product_availability rpa JOIN products p ON p.id=rpa.product_id WHERE rpa.territory_code=? AND p.storefront_status='active'",
  "SELECT 1 ok FROM retail_product_availability WHERE product_id=? AND territory_code=upper(?) LIMIT 1",
])
  assert.ok(
    buildsView(planOf(old)),
    "Guard must flag a DISTINCT view build:\n" + planOf(old).join("\n"),
  );
for (const [i, sql] of statements.entries()) {
  const plan = planOf(sql);
  assert.ok(!buildsView(plan), "Statement " + (i + 1) + " builds a view:\n" + plan.join("\n"));
  assert.ok(
    plan.some((d) => /USING (COVERING )?INDEX rgt_/.test(d)),
    "Statement " + (i + 1) + " must reach availability by index:\n" + plan.join("\n"),
  );
}
// The checked shapes must still be the ones in the source.
for (const fragment of [
  "FROM (SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.territory_code=? LIMIT 1000)",
  "AND EXISTS(SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id AND rpa.territory_code=?) ORDER BY p.updated_at DESC LIMIT 1",
  "FROM retail_product_availability_rows WHERE territory_code=upper(?) AND product_id IN (",
  "(SELECT json_group_array(DISTINCT rpa.territory_code) FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id) territories_json",
  "EXISTS(SELECT 1 FROM retail_product_availability_rows rpa WHERE rpa.product_id=mci.product_id AND rpa.territory_code=upper(?))",
  "SELECT 1 ok FROM retail_product_availability_rows WHERE product_id=? AND territory_code=upper(?) LIMIT 1",
])
  assert.ok(sources.includes(fragment), "Checked statement no longer in source: " + fragment);
console.log(
  "PASS: no application SQL reads the DISTINCT availability view; the six former uses are index-only.",
);
