// The legal inventory scope pages must be exactly the pages of the original
// single query (same rows, order and boundaries, so capture hashes are
// unchanged), while reading by index instead of joining the whole catalog.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const ORIGINAL = `SELECT DISTINCT p.id productId,p.edition_id editionId,p.format,p.storefront_status status,p.source_name sourceName,p.source_external_id sourceItemId,t.territory_code territory,c.channel
    FROM products p JOIN rights_grants g ON g.edition_id=p.edition_id AND g.format=p.format JOIN rights_grant_territories t ON t.grant_id=g.id
    CROSS JOIN (SELECT 'retail' channel UNION ALL SELECT 'subscription' UNION ALL SELECT 'library') c
    WHERE p.format IN ('ebook','audiobook') AND length(t.territory_code)=2 AND t.territory_code<>'ZZ' AND (p.id,t.territory_code,p.format,c.channel)>(?,?,?,?)
    ORDER BY p.id,t.territory_code,p.format,c.channel LIMIT 512`;

const folder = mkdtempSync(join(tmpdir(), "cove-legal-inventory-"));
try {
  const entry = join(folder, "entry.ts");
  writeFileSync(
    entry,
    `export { canonicalScopeRows } from ${JSON.stringify(process.cwd() + "/src/storefront-strangler/current-legal-owner-inventory.ts")};`,
  );
  const artifact = join(folder, "inventory.mjs");
  await build({
    entryPoints: [entry],
    outfile: artifact,
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { canonicalScopeRows } = await import(pathToFileURL(artifact).href);

  const sqlite = new DatabaseSync(":memory:");
  // Production shapes and indexes of the three tables.
  sqlite.exec(`
    CREATE TABLE products(id TEXT PRIMARY KEY NOT NULL, edition_id TEXT NOT NULL, format TEXT NOT NULL,
      storefront_status TEXT NOT NULL DEFAULT 'active', source_name TEXT NOT NULL, source_external_id TEXT NOT NULL);
    CREATE INDEX idx_products_edition ON products(edition_id);
    CREATE TABLE rights_grants(id TEXT PRIMARY KEY NOT NULL, edition_id TEXT NOT NULL, format TEXT NOT NULL,
      territory_code TEXT NOT NULL DEFAULT 'US', sales_channel TEXT NOT NULL DEFAULT 'retail', status TEXT NOT NULL DEFAULT 'active', decision TEXT);
    CREATE INDEX idx_rights_edition_territory ON rights_grants(edition_id,territory_code,format);
    CREATE INDEX idx_rights_grant_live_lookup ON rights_grants(edition_id,status,sales_channel,decision);
    CREATE TABLE rights_grant_territories(grant_id TEXT NOT NULL, territory_code TEXT NOT NULL, PRIMARY KEY(grant_id,territory_code));
    CREATE INDEX idx_rights_grant_territories_lookup ON rights_grant_territories(territory_code,grant_id);
  `);
  const product = sqlite.prepare("INSERT INTO products VALUES(?,?,?,'active','gutenberg',?)");
  const grant = sqlite.prepare("INSERT INTO rights_grants(id,edition_id,format) VALUES(?,?,?)");
  const territory = sqlite.prepare("INSERT INTO rights_grant_territories VALUES(?,?)");
  const codes = ["US", "CA", "GB", "AU", "DE", "ZZ", "USA", "E"];
  let grants = 0;
  for (let n = 1; n <= 2400; n++) {
    const id = "prd_" + String(n).padStart(5, "0"),
      edition = "ed_" + n;
    // Some products are print (excluded), some audiobook.
    const format = n % 97 === 0 ? "print" : n % 13 === 0 ? "audiobook" : "ebook";
    product.run(id, edition, format, String(n));
    // A long run of products with no grant spans several windows.
    if (n > 900 && n <= 1500) continue;
    if (n % 11 === 0) continue;
    const grantCount = n % 17 === 0 ? 2 : 1; // duplicate grants -> DISTINCT
    for (let k = 0; k < grantCount; k++) {
      const g = "g_" + ++grants;
      // A grant for another format must not match.
      grant.run(g, edition, n % 29 === 0 && k === 0 ? "print" : format);
      const many = n === 42 ? 300 : 1 + (n % 4);
      if (n === 42)
        for (let a = 0; a < 26; a++)
          for (let b = 0; b < 26 && a * 26 + b < many; b++)
            territory.run(g, String.fromCharCode(65 + a) + String.fromCharCode(65 + b));
      else for (let c = 0; c < many; c++) territory.run(g, codes[(n + c) % codes.length]);
    }
  }
  const statements = [];
  const d1 = {
    prepare(sql) {
      const bound = (args) => ({
        bind: (...next) => bound(next),
        all: async () => {
          statements.push(sql);
          return { results: sqlite.prepare(sql).all(...args) };
        },
      });
      return bound([]);
    },
  };
  const original = (cursor) => sqlite.prepare(ORIGINAL).all(...cursor);
  const keyOf = (row) => [row.productId, row.territory, row.format, row.channel];
  const plain = (rows) => JSON.stringify(rows.map((r) => ({ ...r })));

  for (const window of [256, 7, 1]) {
    let cursor = ["", "", "", ""],
      pages = 0,
      total = 0;
    for (;;) {
      const expected = original(cursor);
      const actual = await canonicalScopeRows(d1, cursor, window);
      assert.equal(plain(actual), plain(expected), `window ${window}, page ${pages + 1} differs`);
      if (!expected.length) break;
      total += expected.length;
      pages++;
      cursor = keyOf(expected.at(-1));
    }
    assert.ok(pages > 10 && total > 5000, "fixture must span many pages");
  }
  // Cursors inside a product with 900 scopes, at absent ids, and past the end.
  for (const cursor of [
    ["prd_00042", "MM", "ebook", "library"],
    ["prd_00042", "ZZ", "ebook", "subscription"],
    ["prd_00950", "", "", ""],
    ["prd_00999x", "US", "ebook", "retail"],
    ["prd_01499", "ZZ", "ebook", "retail"],
    ["prd_02400", "US", "ebook", "retail"],
    ["zzz", "", "", ""],
  ])
    assert.equal(
      plain(await canonicalScopeRows(d1, cursor)),
      plain(original(cursor)),
      cursor.join("/"),
    );

  // Every statement reaches the three tables by index.
  for (const sql of new Set(statements)) {
    const plan = sqlite
      .prepare("EXPLAIN QUERY PLAN " + sql)
      .all(...Array(sql.split("?").length - 1).fill("prd_00500"))
      .map((r) => r.detail);
    assert.ok(
      !plan.some((d) => /^SCAN (p|g|t|products|rights_grants|rights_grant_territories)\b/.test(d)),
      "Inventory statement scans a table:\n" + sql + "\n" + plan.join("\n"),
    );
    assert.ok(
      !plan.some((d) => /AUTOMATIC/.test(d)),
      "Inventory statement builds an automatic index",
    );
  }
  console.log(
    "PASS: legal inventory scope pages are identical to the original query at every page and cursor, and read by index.",
  );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
