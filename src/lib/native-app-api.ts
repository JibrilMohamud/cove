import { trustedWorkerCountry } from "./cloudflare-country.server";
import { isPublicSeoDocumentPath } from "./public-seo-document-path";

export const canonicalAppOrigin = "https://www.covereads.com";
export const candidateAppOrigin = "https://cove-app-production.cove-jibrilmohamud.workers.dev";
type Client = { country: string; ip: string };
export type NativeAppEnv = {
  COVE_NATIVE_FRONTEND?: string;
  COVE_FRONTEND_OWNER?: { fetch(request: Request): Promise<Response> };
  COVE_NATIVE_CLIENT?: Client;
  DB?: unknown;
  BUCKET?: unknown;
};

export function nativeAppConfigured(env: NativeAppEnv) {
  return (
    env.COVE_NATIVE_FRONTEND === "1" &&
    !env.DB &&
    !env.BUCKET &&
    typeof env.COVE_FRONTEND_OWNER?.fetch === "function"
  );
}

export function nativeAppClient(request: Request): Client | null {
  const country = trustedWorkerCountry(request);
  const ip = request.headers.get("cf-connecting-ip") || "";
  return country && /^[a-fA-F0-9:.]{3,45}$/.test(ip) ? { country, ip } : null;
}

export function nativeCustomerPath(path: string) {
  // These prefixes are not customer API routes; private ingestion, pipelines
  // and owner commands keep their existing separate authenticated transports.
  return (
    isPublicSeoDocumentPath(path) ||
    (/^\/api\/fore\/[a-zA-Z0-9_-]/.test(path) &&
      !/^\/api\/fore\/(?:internal|pipeline|__cove)(?:\/|$)/.test(path) &&
      !/%(?:2f|5c|2e|00)|\\/i.test(path))
  );
}

export function nativeCustomerRequest(request: Request) {
  const url = new URL(request.url);
  return (
    url.origin === canonicalAppOrigin &&
    nativeCustomerPath(url.pathname) &&
    /^[A-Z]{2}$/.test(request.headers.get("x-cove-client-country") || "") &&
    request.headers.get("x-cove-client-country") !== "XX" &&
    /^[a-fA-F0-9:.]{3,45}$/.test(request.headers.get("x-cove-client-ip") || "")
  );
}

export function cleanNativeHeaders(headers: Headers) {
  const result = new Headers(headers);
  for (const name of Array.from(result.keys())) {
    if (
      /^(?:x-cove-|x-vercel-|cf-|oai-authenticated-|oai-authentication-|cloudflare-workers-)/i.test(
        name,
      ) ||
      /^(?:host|content-length|connection|transfer-encoding|forwarded|x-forwarded-for|x-forwarded-host|x-forwarded-proto|x-real-ip|x-fore-authenticated-user-id|x-fore-public-origin)$/i.test(
        name,
      )
    )
      result.delete(name);
  }
  return result;
}

export async function nativeAppApi(request: Request, env: NativeAppEnv): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!path.startsWith("/api/fore/") && !isPublicSeoDocumentPath(path)) return null;
  if (!nativeCustomerPath(path)) return new Response(null, { status: 404 });
  if (!nativeAppConfigured(env)) return new Response("Application unavailable", { status: 503 });
  const client = env.COVE_NATIVE_CLIENT || nativeAppClient(request);
  if (!client) return new Response("Unable to verify territory", { status: 503 });
  const headers = cleanNativeHeaders(request.headers);
  headers.set("x-cove-client-country", client.country);
  headers.set("x-cove-client-ip", client.ip);
  headers.set("cf-connecting-ip", client.ip);
  headers.set("cf-ipcountry", client.country);
  headers.set("x-cove-public-url", canonicalAppOrigin + path + url.search);
  try {
    const response = await env.COVE_FRONTEND_OWNER!.fetch(
      new Request(canonicalAppOrigin + path + url.search, {
        method: request.method,
        headers,
        body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
        redirect: "manual",
        signal: request.signal,
      }),
    );
    // Preserve Set-Cookie, redirects, ranges and binary streaming. No retry
    // of mutations, external HTTP fallback or local persistence.
    return response;
  } catch {
    return Response.json(
      { error: "The requested service is temporarily unavailable." },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
