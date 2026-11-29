import { ownerFirstPaintResponse, type OwnerFirstPaintClientEnv } from "./owner-first-paint-client";
import { verifiedFirstPageShelf } from "../features/fore/bookstore-first-paint";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { renderStranglerStorefront } from "../storefront-strangler/render";
import { sanitizedStorefrontBackendTiming } from "../features/fore/storefront-hedged-fetch";
import { bootstrapFailureKind } from "../storefront-strangler/failure";
import { renderErrorPage } from "./error-page";

type ThinEnv = OwnerFirstPaintClientEnv & {
  COVE_SSR_STAGING?: string;
  COVE_NATIVE_THIN_FIRST_PAINT?: string;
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
  if (
    env.COVE_SSR_STAGING !== "1" ||
    url.origin !== "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev"
  )
    throw Error("native_thin_first_paint_not_enrolled");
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
    const verdict = await env.COVE_STOREFRONT_READ_LIMITER.limit({
      key: `search:catalog:ip:${ip}`,
    });
    if (verdict?.success !== true) throw Error("owner_first_paint:rate-limited");
    phase = "owner";
    const response = await ownerFirstPaintResponse(request, env.COVE_FIRST_PAINT_OWNER, "fetch");
    const value = (await response.json()) as StorefrontBootstrap;
    if (
      !value?.context ||
      !/^[A-Z]{3}$/.test(value.context.currency || "") ||
      !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.context.locale || "") ||
      !Array.isArray(value.context.availableMarkets) ||
      !value.page ||
      typeof value.page !== "object"
    )
      throw Error("thin_invalid_bootstrap");
    verifiedFirstPageShelf(value, {
      country,
      currency: value.context.currency,
      locale: value.context.locale,
      query: new URLSearchParams({
        search: "",
        sort: "popular",
        page: "1",
        currency: value.context.currency,
      }).toString(),
    });
    phase = "render";
    const html = renderStranglerStorefront(value, env.FORE_PUBLIC_URL || url.origin, true);
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "server-timing": [
          ...sanitizedStorefrontBackendTiming(response.headers.get("server-timing")),
          "cove_ssr_local_rights;dur=0",
          "cove_native_thin;dur=0",
          `cove_total;dur=${(performance.now() - start).toFixed(1)}`,
        ].join(", "),
      },
    });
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
