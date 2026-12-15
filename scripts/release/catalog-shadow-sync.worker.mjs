import { sourceSql } from "./catalog-metadata-shadow.mjs";
import {
  REVISION_SQL,
  DELTA_SQL,
  SOURCE_ID,
  TARGET_ID,
  refreshCatalogShadow,
  readFreshShadowPopular,
  readRevisionShadowPopular,
} from "./catalog-shadow-refresh.mjs";
const sourceRoute = "https://legal-authority.internal/__cove/catalog-shadow/source";
const targetPath = "/accounts/private-binding/d1/database/" + TARGET_ID + "/query";
const sourcePath = "/accounts/private-binding/d1/database/" + SOURCE_ID + "/query";
const tokenValid = (x) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const noStore = { "cache-control": "no-store" };

export function shadowBindingAdapter(env) {
  if (
    !tokenValid(env.CATALOG_SHADOW_SOURCE_TOKEN) ||
    !env.CANONICAL_CATALOG_SOURCE ||
    !env.PUBLIC_SOURCE_DB
  )
    throw Error("catalog_shadow_sync_not_enrolled");
  return async ({ method, path, body }) => {
    if (method !== "POST") throw Error("catalog_shadow_method_denied");
    if (path === sourcePath) {
      let input;
      if (body.sql === REVISION_SQL && !body.params?.length) input = { kind: "revision" };
      else if (body.sql === sourceSql && body.params?.length === 2)
        input = { kind: "page", cursor: body.params[0], limit: body.params[1] };
      else if (body.sql === DELTA_SQL && body.params?.length === 1)
        input = { kind: "delta", revision: body.params[0] };
      else throw Error("catalog_shadow_source_query_denied");
      const response = await env.CANONICAL_CATALOG_SOURCE.fetch(
        new Request(sourceRoute, {
          method: "POST",
          headers: {
            authorization: "Bearer " + env.CATALOG_SHADOW_SOURCE_TOKEN,
            "content-type": "application/json",
          },
          body: JSON.stringify(input),
          signal: AbortSignal.timeout(25_000),
        }),
      );
      if (!response.ok || response.headers.get("cache-control") !== "no-store")
        throw Error("catalog_shadow_source_unavailable");
      const receipt = await response.json();
      if (receipt.schema !== "cove.catalog-shadow-source.v1" || !Array.isArray(receipt.results))
        throw Error("catalog_shadow_source_invalid");
      return {
        success: true,
        result: [{ success: true, results: receipt.results, meta: receipt.meta }],
      };
    }
    if (path !== targetPath) throw Error("catalog_shadow_target_denied");
    const prepare = (x) => env.PUBLIC_SOURCE_DB.prepare(x.sql).bind(...(x.params || []));
    // All statements originate from the local closed refresh implementation;
    // the Worker exposes no remote query or write protocol.
    const result = body.batch
      ? await env.PUBLIC_SOURCE_DB.batch(body.batch.map(prepare))
      : [await prepare(body).all()];
    return { success: result.every((x) => x.success === true), result };
  };
}

export default {
  async scheduled(controller, env) {
    if (env.COVE_CATALOG_SHADOW_SYNC_ENABLED !== "1" || controller.cron !== "* * * * *")
      throw Error("catalog_shadow_sync_not_enrolled");
    const result = await refreshCatalogShadow(shadowBindingAdapter(env), {
      account: "private-binding",
      // A rebuild must not monopolize the live primary. Stable generations
      // read only the revision; rebuild work is at most two 500-row pages per tick.
      pages: 2,
      deltaEnabled: true,
    });
    console.info(JSON.stringify({ event: "catalog_shadow_sync", ...result }));
  },
  async fetch(request, env) {
    // Private diagnostic path only. Production storefront must not bind it
    // until the complete catalog contract and current suppression are proven.
    const url = new URL(request.url);
    if (
      url.origin !== "https://catalog-shadow.internal" ||
      !["/popular", "/popular-revision"].includes(url.pathname) ||
      request.method !== "GET" ||
      !tokenValid(env.CATALOG_SHADOW_PROBE_TOKEN) ||
      request.headers.get("authorization") !== "Bearer " + env.CATALOG_SHADOW_PROBE_TOKEN
    )
      return new Response(null, { status: 404, headers: noStore });
    if ([...url.searchParams.keys()].some((k) => !["market", "page", "limit"].includes(k)))
      return new Response(null, { status: 400, headers: noStore });
    try {
      const read =
        url.pathname === "/popular-revision" ? readRevisionShadowPopular : readFreshShadowPopular;
      // Only the revision-fenced consumer may admit a replica. The legacy
      // heartbeat diagnostic and scheduled refresh retain direct primary reads.
      let db = env.PUBLIC_SOURCE_DB;
      if (url.pathname === "/popular-revision") {
        if (typeof db.withSession !== "function") throw Error("shadow_session_unavailable");
        const session = db.withSession("first-unconstrained");
        db = {
          prepare(sql) {
            return {
              bind(...args) {
                return {
                  async all() {
                    const started = performance.now();
                    const receipt = await session.prepare(sql).bind(...args).all();
                    if (
                      receipt.success !== true ||
                      !Array.isArray(receipt.results) ||
                      typeof receipt.meta?.served_by_primary !== "boolean" ||
                      (receipt.meta.rows_written ?? 0) !== 0 ||
                      (receipt.meta.changes ?? 0) !== 0
                    )
                      throw Error("shadow_replica_receipt_invalid");
                    console.info(
                      JSON.stringify({
                        event: "catalog_shadow_projection_read",
                        servedByPrimary: receipt.meta.served_by_primary,
                        servedByRegion: receipt.meta.served_by_region,
                        clockMs: performance.now() - started,
                      }),
                    );
                    return receipt;
                  },
                };
              },
            };
          },
        };
      }
      const result = await read(
        db,
        url.searchParams.get("market"),
        Number(url.searchParams.get("page") || 1),
        Number(url.searchParams.get("limit") || 24),
      );
      return Response.json(result, { headers: noStore });
    } catch {
      return new Response(null, { status: 503, headers: noStore });
    }
  },
};
