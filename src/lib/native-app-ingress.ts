import {
  canonicalAppOrigin,
  candidateAppOrigin,
  nativeAppApi,
  nativeAppClient,
  nativeAppConfigured,
  type NativeAppEnv,
} from "./native-app-api";
import { maybeNativeThinFirstPaint } from "./native-thin-first-paint.server";
import { maybeEdgeFirstPaint } from "./edge-first-paint";
import { edgeCachedPage, edgePageKind } from "./edge-page-cache";
import { withSpeculationRules } from "./speculation-rules";
import { isolateWorkerCountry } from "./cloudflare-country.server";
import { applySecurityHeaders, securityTxt } from "./security-headers";

type Env = NativeAppEnv &
  Parameters<typeof maybeNativeThinFirstPaint>[1] & {
    COVE_EDGE_FIRST_PAINT?: string;
    COVE_EDGE_PAGE_CACHE?: string;
    ASSETS?: { fetch(request: Request): Promise<Response> };
  };

export async function nativeAppIngress(
  request: Request,
  env: Env,
  fallback: () => Promise<Response>,
  // Only the public edge Worker passes its context; the full application
  // Worker behind it never caches pages a second time.
  ctx?: { waitUntil(promise: Promise<unknown>): void },
): Promise<Response> {
  const url = new URL(request.url);
  const seal = (response: Response) => applySecurityHeaders(request, response, env);
  const unavailable = () => seal(new Response("Application unavailable", { status: 503 }));
  if (
    ![canonicalAppOrigin, candidateAppOrigin].includes(url.origin) ||
    !nativeAppConfigured(env) ||
    env.FORE_ENVIRONMENT !== "production"
  )
    return unavailable();
  // The candidate is deliberately read-only. Customer mutations, including
  // payments, remain on the canonical host until the domain is switched.
  if (url.origin === candidateAppOrigin && !["GET", "HEAD"].includes(request.method))
    return seal(new Response(null, { status: 405 }));
  if (
    ["GET", "HEAD"].includes(request.method) &&
    (/^\/(?:_build|assets|icons|fonts|images|covers)\//.test(url.pathname) ||
      /^\/(?:favicon\.ico|manifest\.webmanifest|site\.webmanifest)$/.test(url.pathname))
  )
    return seal(env.ASSETS ? await env.ASSETS.fetch(request) : new Response(null, { status: 503 }));
  const document = securityTxt(request, env);
  if (document) return seal(document);
  const client = nativeAppClient(request);
  if (!client) return unavailable();
  const apiEnv = { ...env, COVE_NATIVE_CLIENT: client };
  // Public catalogue JSON for signed-out visitors, under the rights clock.
  if (ctx && edgePageKind(url) === "json") {
    const cached = await edgeCachedPage(
      request,
      env,
      ctx,
      async () => (await nativeAppApi(request, apiEnv)) ?? new Response(null, { status: 404 }),
    );
    if (cached) return seal(cached);
  }
  const api = await nativeAppApi(request, apiEnv);
  if (api) return seal(api);
  if (url.pathname === "/" && !url.search && request.method === "GET") {
    const safe = isolateWorkerCountry(request);
    if (!safe) return unavailable();
    const scoped = new Request(canonicalAppOrigin + "/", safe);
    const edge = await maybeEdgeFirstPaint(scoped, env);
    if (edge) return seal(withSpeculationRules(edge));
    const thin = await maybeNativeThinFirstPaint(scoped, env);
    if (thin?.ok) return seal(withSpeculationRules(thin));
    if (thin?.status === 429) return seal(thin);
    // Legacy non-enrolled clients retain their original transient fallback.
    await thin?.body?.cancel();
  }
  const page = await edgeCachedPage(request, env, ctx, fallback);
  if (page) return page;
  return fallback();
}
