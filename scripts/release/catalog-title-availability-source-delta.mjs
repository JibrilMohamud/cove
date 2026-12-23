/* eslint-disable prettier/prettier -- Exact reviewed source deltas; never a production release approval. */
import assert from "node:assert/strict";

// Reviewed 2026-12-23. Two exact, reversible edits to pinned files; removing
// them must reproduce the previously reviewed bytes, so no other SQL, caller,
// guard or writer can change under these pins.
//
// 1. search.server.ts: two SELECT-only rights reads use the
//    retail_product_availability_rows view instead of the DISTINCT
//    retail_product_availability view (identical rows for these queries;
//    the DISTINCT view cannot be filtered first and is built in full,
//    ~650k rows in production). No write, binding or caller changes.
export const SEARCH_AVAILABILITY_ROWS_DELTA = Object.freeze([
  [
    "`SELECT DISTINCT product_id FROM retail_product_availability_rows WHERE territory_code=upper(?) AND product_id IN (${placeholders})`",
    "`SELECT DISTINCT product_id FROM retail_product_availability WHERE territory_code=upper(?) AND product_id IN (${placeholders})`",
  ],
  [
    "(SELECT json_group_array(DISTINCT rpa.territory_code) FROM retail_product_availability_rows rpa WHERE rpa.product_id=p.id) territories_json,",
    "(SELECT json_group_array(DISTINCT rpa.territory_code) FROM retail_product_availability rpa WHERE rpa.product_id=p.id) territories_json,",
  ],
]);

// 2. api.server.ts: the Gutenberg source-cache title is passed through
//    cleanCatalogTitle (src/features/fore/catalog-title.ts), which removes
//    leftover library-catalog subfield codes ("Jane Eyre : $b a drama" ->
//    "Jane Eyre: a drama"). Titles without a code are unchanged. Same
//    statement, same column, same rights/source fields.
export const API_CATALOG_TITLE_DELTA = Object.freeze([
  [
    "import { emitIsolatedAnonymousHttpMetric } from \"./anonymous-http-metric.server\";\nimport { cleanCatalogTitle } from \"./catalog-title\";\n",
    "import { emitIsolatedAnonymousHttpMetric } from \"./anonymous-http-metric.server\";\n",
  ],
  ["      String(book.id),\n      cleanCatalogTitle(book.title),\n", "      String(book.id),\n      book.title,\n"],
]);

function reverse(bytes, delta, label) {
  for (const [introduced, original] of delta) {
    assert.equal(bytes.split(introduced).length, 2, label + " delta drifted");
    bytes = bytes.replace(introduced, original);
  }
  return bytes;
}
export const reverseSearchAvailabilityRowsDelta = (bytes) =>
  reverse(bytes, SEARCH_AVAILABILITY_ROWS_DELTA, "Search availability rows");
export const reverseApiCatalogTitleDelta = (bytes) =>
  reverse(bytes, API_CATALOG_TITLE_DELTA, "Catalog title cleanup");
