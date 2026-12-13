import { sourceSql, projectCatalogRow } from "../../scripts/release/catalog-metadata-shadow.mjs";
import { REVISION_SQL, DELTA_SQL } from "../../scripts/release/catalog-shadow-refresh.mjs";

const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
const reject = (status) => new Response(null, { status, headers });
export const CATALOG_SHADOW_SOURCE_ROUTE = "/__cove/catalog-shadow/source";

async function boundedJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("body_missing");
  let bytes = 0,
    body = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 256) {
        await reader.cancel();
        throw Error("body_too_large");
      }
      body += decoder.decode(part.value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    reader.releaseLock();
  }
}

/** Named private owner entrypoint only. No arbitrary SQL, no credential,
 * private asset URL, account, entitlement, payment or authorization export. */
export async function readCatalogShadowSource(request, db) {
  if (
    request.method !== "POST" ||
    new URL(request.url).origin !== "https://legal-authority.internal" ||
    new URL(request.url).pathname !== CATALOG_SHADOW_SOURCE_ROUTE ||
    new URL(request.url).search ||
    request.headers.get("content-type")?.split(";")[0] !== "application/json"
  )
    return reject(405);
  let input;
  try {
    input = await boundedJson(request);
  } catch {
    return reject(400);
  }
  if (!input || typeof input !== "object" || Array.isArray(input)) return reject(400);
  const keys = Object.keys(input).sort().join(",");
  try {
    // Open a new primary-constrained session for every source operation.
    // A replica must never assert that a generation is current.
    if (typeof db?.withSession !== "function") return reject(503);
    const primary = db.withSession("first-primary");
    const execute = async (sql, params = []) => {
      const x = await primary
        .prepare(sql)
        .bind(...params)
        .all();
      if (
        x.success !== true ||
        x.meta?.served_by_primary !== true ||
        !Array.isArray(x.results) ||
        (x.meta.rows_written ?? 0) !== 0 ||
        (x.meta.changes ?? 0) !== 0
      )
        throw Error("shadow_source_receipt_invalid");
      return x;
    };
    let result;
    if (input.kind === "revision" && keys === "kind") {
      const x = await execute(REVISION_SQL);
      if (
        x.results.length !== 1 ||
        !/^[a-f0-9]{32}$/.test(x.results[0].epoch) ||
        !Number.isSafeInteger(x.results[0].revision) ||
        x.results[0].revision < 0
      )
        throw Error("bad_revision");
      result = { results: [{ epoch: x.results[0].epoch, revision: x.results[0].revision }] };
    } else if (
      (input.kind === "page" &&
        keys === "cursor,kind,limit" &&
        Number.isSafeInteger(input.cursor) &&
        input.cursor >= 0 &&
        input.limit === 500) ||
      (input.kind === "delta" &&
        keys === "kind,revision" &&
        Number.isSafeInteger(input.revision) &&
        input.revision >= 0)
    ) {
      const delta = input.kind === "delta";
      const x = delta
        ? await execute(DELTA_SQL, [input.revision])
        : await execute(sourceSql, [input.cursor, input.limit]);
      if (x.results.length > (delta ? 501 : 500)) throw Error("shadow_source_page_overflow");
      result = {
        results: x.results.map((row) => {
          if (delta && row.source_rowid === null)
            return { dirty_rowid: row.dirty_rowid, source_rowid: null };
          const b = projectCatalogRow(row);
          return {
            ...(delta ? { dirty_rowid: row.dirty_rowid } : {}),
            source_rowid: b.source_rowid,
            product_id: b.product_id,
            public_id: b.public_id,
            edition_id: b.edition_id,
            edition_public_id: b.edition_public_id,
            source_external_id: b.source_external_id,
            title: b.title,
            language: b.language,
            storefront_status: row.storefront_status,
            suppressed: row.suppressed,
            availability: row.availability,
            release_status: row.release_status,
            market: b.market,
            authors_json: JSON.stringify(b.authors),
            cover_url: b.cover_url,
            fore_bestseller_score: b.popularity,
            external_book_id: b.external_id,
          };
        }),
        meta: { duration: x.meta.duration, rows_read: x.meta.rows_read },
      };
    } else return reject(400);
    const body = JSON.stringify({ schema: "cove.catalog-shadow-source.v1", ...result });
    if (new TextEncoder().encode(body).length > 2 * 1024 * 1024) return reject(503);
    return new Response(body, { headers: { ...headers, "content-type": "application/json" } });
  } catch {
    return reject(503);
  }
}
