// Three private copies of this exact module. The only binding is the verified,
// non-authorizing relational catalog. No caller input influences the query.
export default {
  async fetch(request, env) {
    if (request.url !== "https://catalog.internal/measure" || request.method !== "GET")
      return new Response(null, { status: 404 });
    const start = performance.now();
    const rows = await env.CATALOG_QUERY_DB.withSession("first-unconstrained")
      .prepare(
        "SELECT d.product_id FROM catalog_search_fts CROSS JOIN catalog_search_documents d ON d.product_id=catalog_search_fts.product_id CROSS JOIN products p ON p.id=d.product_id CROSS JOIN editions e ON e.id=p.edition_id WHERE catalog_search_fts MATCH ? AND d.suppressed=0 AND p.storefront_status='active' AND e.release_status='available' AND p.id>='prd_gutenberg_0' AND p.id<'prd_gutenberg_:' ORDER BY rank,d.product_id LIMIT 24",
      )
      .bind('{title contributors_text isbn13} : ("Austen")')
      .all();
    if (
      !rows.success ||
      typeof rows.meta?.served_by_primary !== "boolean" ||
      rows.meta.rows_written ||
      rows.results.length !== 24
    )
      throw Error("unexpected placement workload");
    const elapsed = performance.now() - start;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(rows.results)),
    );
    return Response.json({
      primary: rows.meta.served_by_primary,
      region: rows.meta.served_by_region ?? null,
      sql: rows.meta.timings?.sql_duration_ms ?? rows.meta.duration,
      db: elapsed,
      digest: Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join(""),
    });
  },
};
