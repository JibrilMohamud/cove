import {
  canonicalAppOrigin,
  candidateAppOrigin,
  nativeAppApi,
  nativeAppClient,
  nativeAppConfigured,
  type NativeAppEnv,
} from "./native-app-api";
import { edgeBibliographicFirstPaint } from "./edge-bibliography";
import { maybeNativeThinFirstPaint } from "./native-thin-first-paint.server";
import { isolateWorkerCountry } from "./cloudflare-country.server";
import { applySecurityHeaders, securityTxt } from "./security-headers";

type Env = NativeAppEnv &
  Parameters<typeof maybeNativeThinFirstPaint>[1] & {
    COVE_EDGE_BIBLIOGRAPHY_ENABLED?: string;
    ASSETS?: { fetch(request: Request): Promise<Response> };
  };

export async function nativeAppIngress(
  request: Request,
  env: Env,
  fallback: () => Promise<Response>,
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
  // An explicitly reviewed independent bibliography has no live offer or
  // entitlement claims. All other routes and markets retain the live owner.
  if (url.pathname === "/" && !url.search && request.method === "GET") {
    const edge = await edgeBibliographicFirstPaint(request, env, client.country, client.ip);
    if (edge) return seal(edge);
  }
  const api = await nativeAppApi(request, { ...env, COVE_NATIVE_CLIENT: client });
  if (api) return seal(api);
  if (url.pathname === "/" && !url.search && request.method === "GET") {
    const safe = isolateWorkerCountry(request);
    if (!safe) return unavailable();
    const thin = await maybeNativeThinFirstPaint(new Request(canonicalAppOrigin + "/", safe), env);
    if (thin?.ok) return seal(thin);
    // Keep the complete native SSR as the fallback for logged-in users and
    // transient first-paint failures. Never fetch Vercel or a seeded catalog.
    await thin?.body?.cancel();
  }
  return fallback();
}
