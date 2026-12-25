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
import { edgeCachedPage, edgePageKind, PRIVATE_HEADERS, withEdgeData } from "./edge-page-cache";
import { withSpeculationRules } from "./speculation-rules";
import { recordWebVitals, webVitalsPath, withWebVitals } from "./web-vitals";
import { isolateWorkerCountry } from "./cloudflare-country.server";
import { applySecurityHeaders, securityTxt } from "./security-headers";

type Env = NativeAppEnv &
  Parameters<typeof maybeNativeThinFirstPaint>[1] & {
    COVE_EDGE_FIRST_PAINT?: string;
    COVE_EDGE_PAGE_CACHE?: string;
    ASSETS?: { fetch(request: Request): Promise<Response> };
  } & Parameters<typeof recordWebVitals>[1];

export async function nativeAppIngress(
  request: Request,
  env: Env,
  // The full application. It receives `forwarded` (never the raw request):
  // the request without any client copy of the edge data header, plus the
  // edge's cached data for the page when it has some.
  fallback: (forwarded: Request) => Promise<Response>,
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
  // Which asset files this release serves, for the next release to keep.
  if (url.pathname === "/__cove/asset-manifest" && request.method === "GET") {
    const manifest = env.ASSETS
      ? await env.ASSETS.fetch(new Request(url.origin + "/cove-asset-manifest.json"))
      : null;
    return seal(
      new Response(manifest?.ok ? manifest.body : null, {
        status: manifest?.ok ? 200 : 404,
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      }),
    );
  }
  const document = securityTxt(request, env);
  if (document) return seal(document);
  const client = nativeAppClient(request);
  if (!client) return unavailable();
  if (url.pathname === webVitalsPath && request.method === "POST")
    return seal(await recordWebVitals(request, env, client));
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
    const home = async () => {
      const edge = await maybeEdgeFirstPaint(scoped, env);
      if (edge) return edge;
      const thin = await maybeNativeThinFirstPaint(scoped, env);
      if (thin?.ok || thin?.status === 429) return thin;
      // Legacy non-enrolled clients retain their original transient fallback.
      await thin?.body?.cancel();
      return fallback(await withEdgeData(request, env, undefined));
    };
    // Signed-out visitors: the owner-rendered home under the rights clock.
    const page = (await edgeCachedPage(request, env, ctx, home)) ?? (await home());
    return seal(restorableHome(request, withWebVitals(withSpeculationRules(page), "home")));
  }
  // Every other page, with the real-user speed beacon (never in the cache).
  const kind = edgePageKind(url);
  const measured = (response: Response) =>
    request.method === "GET"
      ? withWebVitals(response, kind && kind !== "json" && kind !== "home" ? kind : "other")
      : response;
  const app = async () => fallback(await withEdgeData(request, env, ctx));
  const page = await edgeCachedPage(request, env, ctx, app);
  if (page) return measured(page);
  return measured(await app());
}

/**
 * The signed-out home as "private, no-cache" instead of "no-store": still never
 * stored by a shared cache, and revalidated on every load, but the browser may
 * keep it in its back-forward cache, so Back restores it at once. Signed-in
 * requests keep "no-store", so a restored page never shows an old account.
 */
export function restorableHome(request: Request, response: Response): Response {
  if (
    response.status !== 200 ||
    !response.headers.get("content-type")?.startsWith("text/html") ||
    !/^(?:private,\s*)?no-store$/i.test(response.headers.get("cache-control")?.trim() || "") ||
    response.headers.has("set-cookie") ||
    PRIVATE_HEADERS.some((name) => request.headers.has(name))
  )
    return response;
  const headers = new Headers(response.headers);
  headers.set("cache-control", "private, no-cache");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
