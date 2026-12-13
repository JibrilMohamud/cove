// A closed, non-authorizing read path for a verified, pinned shadow generation.
// This module deliberately has no binding to the canonical primary or owner.
// The shadow is NOT a production publication pointer or current rights evidence.
export async function readShadowPopular(db, generation, market, page, limit) {
  if (
    !/^[A-Za-z0-9_-]{1,80}$/.test(generation) ||
    !["US", "AU"].includes(market) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 60 ||
    (page - 1) * limit >= 100_000
  )
    throw Error("shadow_invalid_request");
  const state = await db
    .prepare(
      "SELECT state,copied_rows,verified_rows,verified_at FROM cove_catalog_shadow_progress WHERE generation=?",
    )
    .bind(generation)
    .first();
  if (
    !state ||
    state.state !== "verified" ||
    state.copied_rows !== state.verified_rows ||
    !Number.isSafeInteger(state.verified_at) ||
    state.verified_at <= 0
  )
    throw Error("shadow_not_verified");
  const offset = (page - 1) * limit;
  const [data, count] = await Promise.all([
    db
      .prepare(
        "SELECT payload FROM cove_catalog_shadow_rows WHERE generation=? AND market=? AND visible=1 ORDER BY popularity DESC,external_id,product_id LIMIT ? OFFSET ?",
      )
      .bind(generation, market, limit, offset)
      .all(),
    db
      .prepare(
        "SELECT COUNT(*) total FROM cove_catalog_shadow_rows WHERE generation=? AND market=? AND visible=1",
      )
      .bind(generation, market)
      .first(),
  ]);
  if (!Array.isArray(data.results) || !Number.isSafeInteger(count?.total) || count.total < 0)
    throw Error("shadow_invalid_receipt");
  return {
    generation,
    verifiedAt: state.verified_at,
    count: count.total,
    next: offset + limit < count.total ? page + 1 : null,
    results: data.results.map(({ payload }) => decodeShadowBook(payload, market)),
  };
}

export function decodeShadowBook(payload, market) {
  const b = JSON.parse(payload);
  // No spread or capability fields from stored JSON; this is metadata.
  if (b.visible !== 1 || b.market !== market || !Array.isArray(b.authors))
    throw Error("shadow_visibility_mismatch");
  const id = b.source_external_id;
  const cover = "https://www.gutenberg.org/cache/epub/" + id + "/pg" + id + ".cover.";
  const formats =
    /^[1-9][0-9]{0,8}$/.test(id) &&
    b.edition_id === "ed_gutenberg_" + id &&
    typeof b.cover_url === "string" &&
    b.cover_url.startsWith(cover) &&
    ["small.jpg", "medium.jpg", "large.jpg"].includes(b.cover_url.slice(cover.length))
      ? { "image/jpeg": b.cover_url }
      : {};
  return {
    id: b.public_id,
    productId: b.product_id,
    publicProductId: b.public_id,
    publicEditionId: b.edition_public_id || undefined,
    editionId: b.edition_id,
    sourceExternalId: id,
    sourceName: "gutenberg",
    title: b.title,
    languages: [b.language],
    authors: b.authors.map((name) => ({ name })),
    subjects: [],
    bookshelves: [],
    formats,
    download_count: 0,
    downloadable: false,
    readingAvailability: { state: "unavailable" },
  };
}

export const PINNED_POPULAR_SQL = `WITH head AS MATERIALIZED (
 SELECT c.active_generation generation,c.active_epoch source_epoch,c.active_revision source_revision,c.checked_at,
        p.verified_at,t.total
 FROM cove_catalog_shadow_control c
 JOIN cove_catalog_shadow_progress p ON p.generation=c.active_generation
 JOIN cove_catalog_shadow_totals t ON t.generation=p.generation AND t.market=?
 WHERE c.singleton=1 AND p.state='verified' AND p.copied_rows=p.verified_rows
), page AS MATERIALIZED (
 SELECT payload,popularity,external_id,product_id
 FROM cove_catalog_shadow_rows
 WHERE generation=(SELECT generation FROM head) AND market=? AND visible=1
 ORDER BY popularity DESC,external_id,product_id LIMIT ? OFFSET ?
)
SELECT head.*,page.payload FROM head LEFT JOIN page ON 1
ORDER BY page.popularity DESC,page.external_id,page.product_id`;
