import { test } from "node:test";
import assert from "node:assert/strict";
import { transformSync } from "esbuild";
import { readFileSync } from "node:fs";
const source = readFileSync("src/features/fore/catalog-status.ts", "utf8");
const { catalogStatus } = await import(
  "data:text/javascript;base64," +
    Buffer.from(transformSync(source, { loader: "ts", format: "esm" }).code).toString("base64")
);
test("catalog failures and pending metadata never assert zero results", () => {
  assert.equal(catalogStatus(undefined, true), "Catalog unavailable");
  assert.equal(
    catalogStatus({ preview: true, results: [{}] }, true, true),
    "Books available to read",
  );
  assert.equal(catalogStatus(undefined, false), "Finding books…");
  assert.equal(catalogStatus({ count: 0, countPending: true }, false), "Explore the collection");
  assert.equal(catalogStatus({ count: 0 }, false), "0 books");
  assert.equal(catalogStatus({ count: 1 }, true), "1 book");
});
