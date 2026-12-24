// Catalog titles must not carry library-catalog (MARC) subfield codes, and the
// one-time data migration must apply exactly the ingestion rules.
//   1. cleanCatalogTitle on known production shapes.
//   2. drizzle/0099 run in SQLite gives the same result as cleanCatalogTitle
//      for every case, writes only changed rows, and is a no-op when rerun.
//   3. Ingestion (catalogInsert) stores the cleaned title.
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { transformSync } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "cove-title-"));
try {
  const file = join(dir, "catalog-title.mjs");
  writeFileSync(
    file,
    transformSync(readFileSync("src/features/fore/catalog-title.ts", "utf8"), {
      loader: "ts",
      format: "esm",
    }).code,
  );
  const { cleanCatalogTitle } = await import(pathToFileURL(file).href);

  const cases = [
    ["Jane Eyre : $b a drama in five acts", "Jane Eyre: a drama in five acts"],
    ["The silent Baltic : $b or, Detained near Kiel", "The silent Baltic: or, Detained near Kiel"],
    ["Peter Pan : $b [Peter and Wendy]", "Peter Pan: [Peter and Wendy]"],
    ["Oil! : $b A novel", "Oil!: A novel"],
    [
      "Dress design $b: an account of costume for artists & dressmakers",
      "Dress design: an account of costume for artists & dressmakers",
    ],
    [
      "Skizzen einer Fußreise nach Wien, : $b nebst einer Darstellung",
      "Skizzen einer Fußreise nach Wien: nebst einer Darstellung",
    ],
    [
      "History of Rome: $b to which is prefixed an introduction.; $c By Wm. C. Taylor.",
      "History of Rome: to which is prefixed an introduction.",
    ],
    [
      "Autobiography of Friedrich Froebel $c translated and annotated by Emilie Michaelis ... and H. Keatley Moore.",
      "Autobiography of Friedrich Froebel",
    ],
    ["A title : $b sub one : $b sub two", "A title: sub one: sub two"],
    // Untouched: no subfield code.
    ["Pride and Prejudice", "Pride and Prejudice"],
    ["$1000 a plate", "$1000 a plate"],
    ["The $b-side story", "The $b-side story"],
    ["Price $c", "Price $c"],
    ["  Spaced  ", "  Spaced  "],
  ];
  for (const [raw, expected] of cases)
    assert.equal(
      cleanCatalogTitle(raw),
      expected,
      "cleanCatalogTitle(" + JSON.stringify(raw) + ")",
    );
  assert.equal(cleanCatalogTitle(undefined), undefined);

  const migration = readFileSync("drizzle/0099_clean_catalog_title_codes.sql", "utf8");
  const db = new DatabaseSync(":memory:");
  const tables = ["gutenberg_source_cache", "works", "editions", "catalog_search_documents"];
  for (const table of tables)
    db.exec(`CREATE TABLE ${table}(id INTEGER PRIMARY KEY, title TEXT NOT NULL);
      CREATE TABLE ${table}_writes(id INTEGER);
      CREATE TRIGGER ${table}_au AFTER UPDATE ON ${table} BEGIN INSERT INTO ${table}_writes VALUES(new.id); END;`);
  // Production-like spread: every case plus the same title in upper-case code
  // ("$B" is not a MARC code here and must be left alone).
  const rows = [...cases.map(([raw]) => raw), "Upper : $B kept"];
  for (const table of tables) {
    const insert = db.prepare(`INSERT INTO ${table}(id,title) VALUES(?,?)`);
    rows.forEach((title, i) => insert.run(i + 1, title));
  }
  db.exec(migration);
  for (const table of tables) {
    const stored = db.prepare(`SELECT id,title FROM ${table} ORDER BY id`).all();
    stored.forEach(({ id, title }) =>
      assert.equal(
        title,
        cleanCatalogTitle(rows[id - 1]),
        table + " row " + id + " differs from cleanCatalogTitle",
      ),
    );
    const changed = rows.filter((title) => cleanCatalogTitle(title) !== title).length;
    assert.equal(
      db.prepare(`SELECT COUNT(*) n FROM ${table}_writes`).get().n,
      changed,
      table + ": the migration must write only rows whose title changes",
    );
    assert.equal(
      db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE title GLOB '*[ :]$[bc][ :]*'`).get().n,
      0,
    );
  }
  db.exec(`DELETE FROM editions_writes`);
  db.exec(migration);
  assert.equal(
    db.prepare(`SELECT COUNT(*) n FROM editions_writes`).get().n,
    0,
    "Rerunning 0099 must be a no-op",
  );

  // Ingestion stores the cleaned title in the source cache (field 1).
  const api = readFileSync("src/features/fore/api.server.ts", "utf8");
  assert.ok(api.includes('import { cleanCatalogTitle } from "./catalog-title";'));
  assert.ok(
    api.includes("      String(book.id),\n      cleanCatalogTitle(book.title),\n"),
    "catalogInsert must clean the title",
  );
  console.log(
    `PASS: catalog titles are cleaned at ingestion and 0099 matches cleanCatalogTitle on ${cases.length} cases in ${tables.length} tables.`,
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
