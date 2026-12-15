import { isolateWorkerCountry } from "./cloudflare-country.server";
import {
  isStagingStaticAsset,
  rejectUnauthenticatedStagingRequest,
  stageNoStore,
} from "./cloudflare-ssr-stage-gate.server";
import { maybeEdgeFirstPaint } from "./edge-first-paint";
import { maybeNativeThinFirstPaint } from "./native-thin-first-paint.server";
import { applySecurityHeaders } from "./security-headers";
import type { OwnerFirstPaintClientEnv } from "./owner-first-paint-client";

type StageEnv = OwnerFirstPaintClientEnv & {
  COVE_SSR_STAGING?: string;
  COVE_EDGE_FIRST_PAINT?: string;
  COVE_SSR_STAGING_GATE_KEY?: string;
  COVE_NATIVE_THIN_FIRST_PAINT?: string;
  COVE_CANONICAL_READONLY_RPC?: string;
  COVE_CANONICAL_READONLY_FETCH?: string;
  COVE_CANONICAL_READONLY?: { query?: unknown };
  COVE_CANONICAL_LEGAL_WRITE_LOCK?: string;
  COVE_PUBLICATION_COMMANDS_ENABLED?: string;
  COVE_STOREFRONT_READ_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
  DB?: unknown;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  FORE_PUBLIC_URL?: string;
  FORE_ENVIRONMENT?: string;
  FORE_CSP_REPORT_URI?: string;
};

const origin = "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev";

// Public static cover bytes are already in the reviewed stage asset bundle.
// Do not send the bearer to production, relax CORP, or proxy arbitrary URLs.
export function stageStaticCoverPath(value: string | null): string | null {
  return /^https:\/\/www\.covereads\.com\/covers\/(?:[0-9]+\.(?:jpg|png)|thumbs\/[0-9]+\.webp)$/.test(
    value || "",
  )
    ? value!.slice("https://www.covereads.com".length)
    : null;
}

type CoverElement = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
};
type CoverRewriter = {
  on(selector: string, handler: { element(element: CoverElement): void }): CoverRewriter;
  transform(response: Response): Response;
};

function stageSameOriginCovers(response: Response): Response {
  const { HTMLRewriter } = globalThis as unknown as {
    HTMLRewriter: new () => CoverRewriter;
  };
  return new HTMLRewriter()
    .on("img[src]", {
      element(element) {
        const path = stageStaticCoverPath(element.getAttribute("src"));
        if (path) element.setAttribute("src", path);
      },
    })
    .transform(response);
}

/** Actual Workers entry before Nitro initializes. No alternative authority,
 * cache, warmup or benchmark-specific response. Non-homepage journeys retain
 * the original native Request and bindings at the framework boundary. */
export async function nativeStageIngress(
  request: Request,
  env: StageEnv,
  fallback: () => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url);
  const seal = (response: Response) =>
    stageNoStore(applySecurityHeaders(request, response, env), true);
  const unavailable = () => seal(new Response("Staging unavailable", { status: 503 }));
  if (env.COVE_SSR_STAGING !== "1" || url.origin !== origin) return unavailable();
  const rejected = await rejectUnauthenticatedStagingRequest(request, env);
  if (rejected) return rejected;
  if (
    env.DB ||
    env.COVE_CANONICAL_READONLY_RPC !== "1" ||
    env.COVE_CANONICAL_READONLY_FETCH === "1" ||
    typeof env.COVE_CANONICAL_READONLY?.query !== "function"
  )
    return unavailable();
  if (env.COVE_CANONICAL_LEGAL_WRITE_LOCK === "1" || env.COVE_PUBLICATION_COMMANDS_ENABLED === "1")
    return fallback();
  if (isStagingStaticAsset(url.pathname)) {
    return seal(env.ASSETS ? await env.ASSETS.fetch(request) : new Response(null, { status: 503 }));
  }
  if (request.method !== "GET" || url.pathname !== "/" || url.search) return fallback();
  if (env.COVE_NATIVE_THIN_FIRST_PAINT !== "1") return unavailable();
  const safe = isolateWorkerCountry(request);
  if (!safe) return unavailable();
  const headers = new Headers(safe.headers);
  headers.delete("authorization");
  const anonymous = new Request(safe, { headers });
  const edge = await maybeEdgeFirstPaint(new Request("https://www.covereads.com/", anonymous), env);
  const response = edge || (await maybeNativeThinFirstPaint(anonymous, env));
  if (!response) return fallback();
  const secured = seal(response);
  const resultHeaders = new Headers(secured.headers);
  resultHeaders.set(
    "server-timing",
    [resultHeaders.get("server-timing"), "cove_native_ingress;dur=0"].filter(Boolean).join(", "),
  );
  const sealed = new Response(secured.body, {
    status: secured.status,
    statusText: secured.statusText,
    headers: resultHeaders,
  });
  return sealed.ok ? stageSameOriginCovers(sealed) : sealed;
}
