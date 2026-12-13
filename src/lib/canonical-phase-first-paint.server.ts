import {
  canUseLeanAnonymousBootstrap,
  serveLeanAnonymousBootstrap,
} from "../features/fore/storefront-anonymous-bootstrap.server";
import type { CoveEnv } from "../features/fore/api.server";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { verifiedFirstPageShelf } from "../features/fore/bookstore-first-paint";
import { sanitizedStorefrontBackendTiming } from "../features/fore/storefront-hedged-fetch";
import { renderStranglerStorefront } from "../storefront-strangler/render";
import { bootstrapFailureKind } from "../storefront-strangler/failure";
import { renderErrorPage } from "./error-page";

const origin = "https://cove-storefront-phase-staging.cove-jibrilmohamud.workers.dev";
type PhaseEnv = CoveEnv & {
  COVE_CANONICAL_READONLY_FETCH?: string;
  COVE_CANONICAL_READONLY_RPC?: string;
  COVE_NATIVE_FRONTEND?: string;
  COVE_OWNER_FIRST_PAINT_RPC?: string;
  COVE_PUBLICATION_COMMANDS_ENABLED?: string;
};

/** The protected phase Worker exercises its original, provider-enforced
 * primary-only REST reads with the same lightweight HTML renderer as the
 * production owner. The outer server must first enforce its staging bearer
 * and replace untrusted country headers. Never route other origins here. */
export async function maybeCanonicalPhaseFirstPaint(
  request: Request,
  env: PhaseEnv,
  requestStarted: number,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (url.origin !== origin || env.COVE_SSR_STAGING !== "1") return null;
  if (request.method !== "GET" || url.pathname !== "/" || url.search) return null;
  const source = new Request(new URL("/api/fore/storefront/bootstrap", url), {
    headers: request.headers,
    signal: request.signal,
  });
  if (!canUseLeanAnonymousBootstrap(source, env)) return null;

  const unavailable = (status = 503) =>
    new Response(renderErrorPage(), {
      status,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    });
  if (
    env.COVE_CANONICAL_READONLY_FETCH !== "1" ||
    env.COVE_CANONICAL_READONLY_RPC === "1" ||
    env.COVE_NATIVE_FRONTEND === "1" ||
    env.COVE_OWNER_FIRST_PAINT_RPC === "1" ||
    env.COVE_CANONICAL_LEGAL_WRITE_LOCK === "1" ||
    env.COVE_PUBLICATION_COMMANDS_ENABLED === "1" ||
    (env.DB as { covePrimaryOnlyReadTransport?: boolean } | undefined)
      ?.covePrimaryOnlyReadTransport !== true
  )
    return unavailable();

  try {
    const response = await serveLeanAnonymousBootstrap(source, env);
    if (!response.ok) return unavailable(response.status === 429 ? 429 : 503);
    const bootstrap = (await response.json()) as StorefrontBootstrap;
    const country = request.headers.get("x-cove-client-country") || "";
    verifiedFirstPageShelf(bootstrap, {
      country,
      currency: bootstrap.context.currency,
      locale: bootstrap.context.locale,
      query: new URLSearchParams({
        search: "",
        sort: "popular",
        page: "1",
        currency: bootstrap.context.currency,
      }).toString(),
    });
    const renderStarted = performance.now();
    const html = renderStranglerStorefront(bootstrap, origin, true);
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "server-timing": [
          ...sanitizedStorefrontBackendTiming(response.headers.get("server-timing")),
          "cove_ssr_local_rights;dur=0",
          "cove_phase_thin_renderer;dur=0",
          `cove_render;dur=${(performance.now() - renderStarted).toFixed(1)}`,
          `cove_total;dur=${(performance.now() - requestStarted).toFixed(1)}`,
        ].join(", "),
      },
    });
  } catch (error) {
    return unavailable(bootstrapFailureKind(error) === "rate-limited" ? 429 : 503);
  }
}
