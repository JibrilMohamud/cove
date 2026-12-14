import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const source = "4bd657ac-8789-403e-a28c-93aba8d0a989";
const target = "bbcc3141-9d92-4799-b30d-9b99d6e5529d";
const digest = "7541cc01ee9313df1c5ae047142cc3d82ace5d15cfc0035d859286e1cccd2511";
const check = `SELECT state,source_epoch,source_revision,verified_at,
(SELECT count(*) FROM products) products,
(SELECT count(*) FROM catalog_search_documents) documents,
(SELECT count(*) FROM sqlite_master WHERE name IN ('idx_query_visible_documents','idx_query_scope_product','idx_query_scope_edition','idx_query_scope_category','idx_query_selected_product')) indexes,
(SELECT count(*) FROM sqlite_master WHERE name IN ('cove_query_language_categories','cove_query_language_category_build','cove_query_language_categories_seal_insert','cove_query_language_categories_seal_update','cove_query_language_categories_seal_delete','cove_query_language_categories_publish')) installed
FROM cove_query_build WHERE singleton=1`;
const compare = `WITH expected AS MATERIALIZED (SELECT language,categories FROM cove_query_language_category_build),
actual AS MATERIALIZED (SELECT language,categories FROM cove_query_language_categories)
SELECT (SELECT count(*) FROM expected) languages,
(SELECT count(*) FROM (SELECT * FROM expected EXCEPT SELECT * FROM actual)) missing,
(SELECT count(*) FROM (SELECT * FROM actual EXCEPT SELECT * FROM expected)) extra,
(SELECT count(*) FROM cove_query_language_categories c CROSS JOIN cove_query_build b WHERE c.source_epoch<>b.source_epoch OR c.source_revision<>b.source_revision) stale`;
// query returns rows of one statement. apply submits the reviewed SQL as one
// target-only migration. A lost acknowledgement is reconciled, never replayed.
export async function activateLanguageSummary({ query, apply, expectedProducts = 82247 }) {
  const sql = readFileSync("infra/catalog-query/0009_language_category_summary.sql", "utf8");
  assert.equal(createHash("sha256").update(sql).digest("hex"), digest);
  async function inspect() {
    const [rows, revision] = await Promise.all([
      query(target, check),
      query(source, "SELECT epoch,revision FROM cove_query_revision WHERE singleton=1"),
    ]);
    assert.equal(rows.length, 1);
    assert.equal(revision.length, 1);
    const b = rows[0];
    assert(
      b.state === "verified" &&
        b.verified_at > 0 &&
        b.indexes === 5 &&
        b.products === expectedProducts &&
        b.documents === expectedProducts,
      "Unexpected target generation",
    );
    assert(
      b.source_epoch === revision[0].epoch && b.source_revision === revision[0].revision,
      "Primary revision changed",
    );
    return { ...b };
  }
  const first = await inspect();
  assert([0, 6].includes(first.installed), "Partial migration requires reconciliation");
  if (!first.installed) {
    assert.equal(typeof apply, "function", "Migration missing");
    try {
      await apply(target, sql);
    } catch (error) {
      if ((await inspect()).installed !== 6) throw error;
    }
  }
  const [parity] = await query(target, compare);
  assert(
    parity.languages > 0 && parity.missing === 0 && parity.extra === 0 && parity.stale === 0,
    "Language facet parity failed",
  );
  assert.deepEqual(
    await inspect(),
    { ...first, installed: 6 },
    "Generation changed during verification",
  );
  return {
    source,
    target,
    digest,
    epoch: first.source_epoch,
    revision: first.source_revision,
    languages: parity.languages,
    products: first.products,
  };
}
