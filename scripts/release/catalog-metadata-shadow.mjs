// The source operation is a closed, read-only bounded projection.
// Deliberately NOT INDEXED: production EXPLAIN showed idx_products_source
// caused a full source sort on every page; rowid seek avoids it.
export const sourceSql =
  `SELECT p.rowid source_rowid,p.id product_id,COALESCE(p.public_id,p.id) public_id,p.edition_id,e.public_id edition_public_id,p.source_external_id,e.title,e.language,p.storefront_status,d.suppressed,d.availability,e.release_status,CASE WHEN p.id>='prd_gutenberg_pgau_' AND p.id<'prd_gutenberg_pgau` +
  "`" +
  `' THEN 'AU' WHEN p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:' THEN 'US' ELSE 'OTHER' END market,
(SELECT json_group_array(c.name) FROM edition_contributors ec JOIN contributors c ON c.id=ec.contributor_id WHERE ec.edition_id=e.id AND ec.role='author') authors_json,
(SELECT av.source_url FROM digital_assets da JOIN asset_versions av ON av.id=da.current_version_id WHERE da.edition_id=e.id AND da.kind='cover' LIMIT 1) cover_url,
d.fore_bestseller_score,d.external_book_id
FROM products p NOT INDEXED CROSS JOIN editions e ON e.id=p.edition_id CROSS JOIN catalog_search_documents d ON d.product_id=p.id
WHERE p.rowid>? AND p.source_name='gutenberg' AND p.format='ebook' ORDER BY p.rowid LIMIT ?`;

export function projectCatalogRow(row) {
  if (
    !Number.isSafeInteger(row.source_rowid) ||
    row.source_rowid <= 0 ||
    !/^prd_gutenberg_[a-zA-Z0-9_]+$/.test(row.product_id) ||
    !["US", "AU", "OTHER"].includes(row.market) ||
    typeof row.title !== "string" ||
    typeof row.language !== "string" ||
    !Number.isFinite(row.fore_bestseller_score)
  )
    throw Error("invalid_catalog_shadow_row");
  const authors = JSON.parse(row.authors_json || "[]");
  if (!Array.isArray(authors) || authors.some((name) => typeof name !== "string"))
    throw Error("invalid_catalog_shadow_authors");
  const id = row.source_external_id;
  const expected = "https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".cover.";
  const cover =
    /^[1-9][0-9]{0,8}$/.test(id) &&
    row.edition_id === "ed_gutenberg_" + id &&
    typeof row.cover_url === "string" &&
    row.cover_url.startsWith(expected) &&
    ["small.jpg", "medium.jpg", "large.jpg"].includes(row.cover_url.slice(expected.length))
      ? row.cover_url
      : null;
  // Build a closed data object. Never spread source rows, copy access links,
  // or treat a catalog visibility flag as a legal authorization.
  return {
    source_rowid: row.source_rowid,
    product_id: row.product_id,
    public_id: row.public_id,
    edition_id: row.edition_id,
    edition_public_id: row.edition_public_id,
    source_external_id: id,
    title: row.title,
    language: row.language,
    market: row.market,
    visible:
      row.market !== "OTHER" &&
      row.storefront_status === "active" &&
      row.suppressed === 0 &&
      row.availability === "available" &&
      row.release_status === "available"
        ? 1
        : 0,
    authors,
    cover_url: cover,
    popularity: row.fore_bestseller_score,
    external_id: row.external_book_id,
  };
}

export async function runCatalogShadow(request, options) {
  const { account, source, target, generation, mode, pages = 10 } = options;
  if (
    source !== "4bd657ac-8789-403e-a28c-93aba8d0a989" ||
    target !== "55b6f6b1-472b-4697-a78d-6dadd1fe49bd" ||
    source === target ||
    !/^[a-zA-Z0-9_-]{1,80}$/.test(generation) ||
    !["copy", "verify"].includes(mode) ||
    !Number.isInteger(pages) ||
    pages < 1 ||
    pages > 20
  )
    throw Error("invalid_shadow_config");
  const path = (id) => "/accounts/" + account + "/d1/database/" + id + "/query";
  const query = async (id, body) => {
    const result = await request({ method: "POST", path: path(id), body });
    if (
      !result.success ||
      !Array.isArray(result.result) ||
      result.result.some((r) => r.success === false)
    )
      throw Error("catalog_shadow_query_failed");
    return result.result;
  };
  const status = async () =>
    (
      await query(target, {
        sql: "SELECT * FROM cove_catalog_shadow_progress WHERE generation=?",
        params: [generation],
      })
    )[0].results[0];
  const expectedState = mode === "copy" ? "building" : "copied";
  const cursorKey = mode === "copy" ? "cursor" : "verify_cursor";
  const countKey = mode === "copy" ? "copied_rows" : "verified_rows";
  const out = [];
  for (let i = 0; i < pages; i++) {
    const state = await status();
    if (!state) throw Error("catalog_shadow_generation_missing");
    if (state.state !== expectedState) return { state, pages: out };
    const cursor = state[cursorKey];
    const result = (await query(source, { sql: sourceSql, params: [cursor, 500] }))[0];
    const rows = result.results.map(projectCatalogRow);
    if (rows.some((r, j) => r.source_rowid <= (j ? rows[j - 1].source_rowid : cursor)))
      throw Error("catalog_shadow_cursor_not_monotonic");
    if (rows.length === 0) {
      const n = (
        await query(target, {
          sql: "SELECT COUNT(*) n FROM cove_catalog_shadow_rows WHERE generation=?",
          params: [generation],
        })
      )[0].results[0].n;
      if (n !== state.copied_rows || (mode === "verify" && n !== state.verified_rows))
        throw Error("catalog_shadow_count_mismatch");
      await query(target, {
        sql:
          "UPDATE cove_catalog_shadow_progress SET state=?,verified_at=? WHERE generation=? AND state=? AND " +
          cursorKey +
          "=?",
        params: [
          mode === "copy" ? "copied" : "verified",
          mode === "verify" ? Date.now() : null,
          generation,
          expectedState,
          cursor,
        ],
      });
      return { state: await status(), pages: out };
    }
    const end = rows.at(-1).source_rowid;
    if (mode === "copy") {
      // Guard every insert and the checkpoint by the old cursor. One atomic
      // D1 batch means lost acknowledgements resume from durable progress.
      const batch = [];
      let chunk = [];
      const add = () => {
        if (!chunk.length) return;
        batch.push({
          sql: `INSERT INTO cove_catalog_shadow_rows(generation,source_rowid,product_id,market,visible,title,language,popularity,external_id,payload)
SELECT ?,json_extract(value,'$.source_rowid'),json_extract(value,'$.product_id'),json_extract(value,'$.market'),json_extract(value,'$.visible'),json_extract(value,'$.title'),json_extract(value,'$.language'),json_extract(value,'$.popularity'),json_extract(value,'$.external_id'),value FROM json_each(?)
WHERE EXISTS(SELECT 1 FROM cove_catalog_shadow_progress WHERE generation=? AND state='building' AND cursor=?)`,
          params: [generation, JSON.stringify(chunk), generation, cursor],
        });
        chunk = [];
      };
      for (const row of rows) {
        const next = [...chunk, row];
        if (new TextEncoder().encode(JSON.stringify(next)).length > 60_000) {
          add();
          if (new TextEncoder().encode(JSON.stringify([row])).length > 60_000)
            throw Error("catalog_shadow_row_too_large");
        }
        chunk.push(row);
      }
      add();
      batch.push({
        sql: "UPDATE cove_catalog_shadow_progress SET cursor=?,copied_rows=copied_rows+? WHERE generation=? AND state='building' AND cursor=?",
        params: [end, rows.length, generation, cursor],
      });
      const wrote = await query(target, { batch });
      if (wrote.at(-1).meta?.changes !== 1) throw Error("catalog_shadow_checkpoint_race");
    } else {
      const copies = (
        await query(target, {
          sql: "SELECT payload FROM cove_catalog_shadow_rows WHERE generation=? AND source_rowid>? AND source_rowid<=? ORDER BY source_rowid",
          params: [generation, cursor, end],
        })
      )[0].results;
      // Compare the exact closed projection, including authors, covers,
      // ordering fields, inactive status and all identities, for every row.
      if (
        copies.length !== rows.length ||
        copies.some((x, j) => JSON.stringify(JSON.parse(x.payload)) !== JSON.stringify(rows[j]))
      )
        throw Error("catalog_shadow_row_parity_failed_at_" + cursor);
      const wrote = await query(target, {
        sql: "UPDATE cove_catalog_shadow_progress SET verify_cursor=?,verified_rows=verified_rows+? WHERE generation=? AND state='copied' AND verify_cursor=?",
        params: [end, rows.length, generation, cursor],
      });
      if (wrote[0].meta?.changes !== 1) throw Error("catalog_shadow_verify_race");
    }
    out.push({
      end,
      rows: rows.length,
      sourceSqlMs: result.meta?.duration,
      sourceRowsRead: result.meta?.rows_read,
    });
  }
  return { state: await status(), pages: out };
}
