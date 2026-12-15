import {
  ownerFirstPaintHtmlResponse,
  type OwnerFirstPaintClientEnv,
} from "./owner-first-paint-client";
import { sanitizedStorefrontBackendTiming } from "../features/fore/storefront-hedged-fetch";
import { bootstrapFailureKind } from "../storefront-strangler/failure";
import { renderErrorPage } from "./error-page";

type ThinEnv = OwnerFirstPaintClientEnv & {
  COVE_SSR_STAGING?: string;
  COVE_NATIVE_THIN_FIRST_PAINT?: string;
  FORE_ENVIRONMENT?: string;
  FORE_PUBLIC_URL?: string;
  COVE_STOREFRONT_READ_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
};
/** Anonymous root only. Account, filtered browse, reader and API routes retain
 * their existing framework routes. No React/account/reader import on this path. */
export async function maybeNativeThinFirstPaint(
  request: Request,
  env: ThinEnv,
): Promise<Response | null> {
  if (env.COVE_NATIVE_THIN_FIRST_PAINT !== "1") return null;
  const url = new URL(request.url);
  const stage =
    env.COVE_SSR_STAGING === "1" &&
    url.origin === "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev";
  const production =
    env.COVE_SSR_STAGING !== "1" &&
    env.FORE_ENVIRONMENT === "production" &&
    [
      "https://www.covereads.com",
      "https://cove-storefront-production.cove-jibrilmohamud.workers.dev",
    ].includes(url.origin);
  if (!stage && !production) throw Error("native_thin_first_paint_not_enrolled");
  if (request.method !== "GET" || url.pathname !== "/" || url.search) return null;
  for (const name of [
    "authorization",
    "cookie",
    "oai-authenticated-user-id",
    "oai-authenticated-user-email",
    "x-fore-authenticated-user-id",
  ])
    if (request.headers.has(name)) return null;
  const country = request.headers.get("x-cove-client-country") || "";
  const ip = request.headers.get("cf-connecting-ip") || "";
  const start = performance.now();
  let phase = "limit";
  try {
    if (
      !/^[A-Z]{2}$/.test(country) ||
      country === "XX" ||
      !ip ||
      env.COVE_OWNER_FIRST_PAINT_RPC !== "1" ||
      env.COVE_OWNER_FIRST_PAINT_TRANSPORT !== "fetch" ||
      typeof env.COVE_FIRST_PAINT_OWNER?.fetch !== "function" ||
      typeof env.COVE_STOREFRONT_READ_LIMITER?.limit !== "function"
    )
      throw Error("thin_not_enrolled");
    const limiterStarted = performance.now();
    const verdict = await env.COVE_STOREFRONT_READ_LIMITER.limit({
      key: `search:catalog:ip:${ip}`,
    });
    const limiterMs = performance.now() - limiterStarted;
    if (verdict?.success !== true) throw Error("owner_first_paint:rate-limited");
    phase = "owner";
    const { response, trace, headersMs } = await ownerFirstPaintHtmlResponse(
      request,
      env.COVE_FIRST_PAINT_OWNER,
    );
    console.info(
      JSON.stringify({
        event: "native_first_paint_headers",
        trace,
        serviceClockMs: headersMs,
        limiterClockMs: limiterMs,
        outsideServiceClockMs: Math.max(0, performance.now() - start - headersMs),
        totalClockMs: performance.now() - start,
      }),
    );
    // The owner validates the current DTO and renders before its response.
    // Forward that request-owned stream without a nested JSON round trip.
    const headers = new Headers({
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-cove-performance-trace": trace,
      "server-timing": [
        ...sanitizedStorefrontBackendTiming(response.headers.get("server-timing")),
        `cove_service_headers;dur=${headersMs.toFixed(1)}`,
        `cove_frontend_limiter;dur=${limiterMs.toFixed(1)}`,
        `cove_frontend_outside_service;dur=${Math.max(0, performance.now() - start - headersMs).toFixed(1)}`,
        "cove_ssr_local_rights;dur=0",
        "cove_native_thin;dur=0",
        ...(response.headers.get("x-cove-owner-read-mode") === "split-ui-v1"
          ? ["cove_owner_split_ui;dur=0"]
          : []),
        `cove_total;dur=${(performance.now() - start).toFixed(1)}`,
      ].join(", "),
    });
    return new Response(response.body, { headers });
  } catch (error) {
    const kind = bootstrapFailureKind(error);
    console.warn(JSON.stringify({ event: "native_first_paint_failed", phase, kind }));
    return new Response(renderErrorPage(), {
      status: kind === "rate-limited" ? 429 : 503,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "server-timing": `cove_ssr_empty;dur=0, cove_ssr_primary_transport_or_invalid;dur=0, cove_ssr_read_${phase === "limit" ? "limit" : "catalog"};dur=0`,
      },
    });
  }
}
