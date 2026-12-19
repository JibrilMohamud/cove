import { shelfSource } from "./shelf-version";
import { isShelfTerritory } from "../storefront-strangler/territory-shelf";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { sanitizedStorefrontBackendTiming } from "../features/fore/storefront-hedged-fetch";
import { renderErrorPage } from "./error-page";
import {
  presentationDigest,
  presentationDigestPattern,
  presentationMaxBytes,
  presentationPath,
  presentationPrimary,
  presentationSchema,
} from "./first-paint-presentation-receipt";

type Port = { fetch?: (request: Request) => Promise<Response> };
type Env = {
  COVE_EDGE_FIRST_PAINT?: string;
  COVE_SHELF_AUTHORITY?: {
    getByName(name: string): { storefrontV1(raw: string): Promise<Response> };
  };
  COVE_OWNER_FIRST_PAINT_RPC?: string;
  COVE_OWNER_FIRST_PAINT_TRANSPORT?: string;
  COVE_NATIVE_THIN_FIRST_PAINT?: string;
  COVE_FIRST_PAINT_OWNER?: Port;
  COVE_STOREFRONT_READ_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
};
type Entry = { digest: string; html: string; bytes: number };
const pages = new Map<string, Entry>();
let storedBytes = 0;
const maxEntries = 16,
  maxBytes = 2 * 1024 * 1024;

function remember(key: string, entry: Entry) {
  const previous = pages.get(key);
  if (previous) {
    storedBytes -= previous.bytes;
    pages.delete(key);
  }
  while (pages.size && (pages.size >= maxEntries || storedBytes + entry.bytes > maxBytes)) {
    const oldest = pages.keys().next().value!;
    storedBytes -= pages.get(oldest)!.bytes;
    pages.delete(oldest);
  }
  if (entry.bytes <= maxBytes) {
    pages.set(key, entry);
    storedBytes += entry.bytes;
  }
}
function error(status: number) {
  return new Response(renderErrorPage(), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
export async function maybeEdgeFirstPaint(request: Request, env: Env): Promise<Response | null> {
  const url = new URL(request.url);
  if (
    env.COVE_EDGE_FIRST_PAINT !== "1" ||
    env.COVE_NATIVE_THIN_FIRST_PAINT !== "1" ||
    url.origin !== "https://www.covereads.com" ||
    url.pathname !== "/" ||
    url.search ||
    request.method !== "GET" ||
    [
      "authorization",
      "cookie",
      "oai-authenticated-user-id",
      "oai-authenticated-user-email",
      "x-fore-authenticated-user-id",
    ].some((h) => request.headers.has(h))
  )
    return null;
  const country = request.headers.get("x-cove-client-country") || "";
  const ip = request.headers.get("cf-connecting-ip") || "";
  const language = request.headers.get("accept-language") || "";
  if (
    !/^[A-Z]{2}$/.test(country) ||
    country === "XX" ||
    !/^[a-f0-9:.]{3,64}$/i.test(ip) ||
    language.length > 512 ||
    !/^[A-Za-z0-9,;=*. _-]*$/.test(language) ||
    env.COVE_OWNER_FIRST_PAINT_RPC !== "1" ||
    env.COVE_OWNER_FIRST_PAINT_TRANSPORT !== "fetch" ||
    (!(isShelfTerritory(country) && env.COVE_SHELF_AUTHORITY) &&
      typeof env.COVE_FIRST_PAINT_OWNER?.fetch !== "function") ||
    typeof env.COVE_STOREFRONT_READ_LIMITER?.limit !== "function"
  )
    return error(503);
  const start = performance.now();
  const key = JSON.stringify([country, language]);
  // Snapshot only immutable strings; never share an in-flight request or
  // response stream across Worker invocations.
  const cached = pages.get(key);
  const nonce = crypto.randomUUID().replaceAll("-", "");
  try {
    const verdict = await env.COVE_STOREFRONT_READ_LIMITER.limit({
      key: "search:catalog:ip:" + ip,
    });
    if (verdict?.success !== true) return error(verdict?.success === false ? 429 : 503);
    const serviceStarted = performance.now();
    const intent = JSON.stringify({ nonce, country, ip, language, digest: cached?.digest ?? null });
    let direct = isShelfTerritory(country) && env.COVE_SHELF_AUTHORITY;
    let response: Response | undefined;
    if (direct) {
      try {
        response = await direct.getByName("cove-staged-legal-global-v1").storefrontV1(intent);
        if (!(response instanceof Response)) return error(503);
      } catch (e) {
        // A pre-v1 receiver never executed a handler. No other error can
        // switch authority or reuse local HTML during an owner rollback.
        if (!(
          e instanceof TypeError &&
          e.message === 'The RPC receiver does not implement the method "storefrontV1".'
        ))
          throw e;
        direct = false;
      }
    }
    if (!direct)
      response = await env.COVE_FIRST_PAINT_OWNER!.fetch!(
        new Request(presentationPath, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: intent,
          signal: request.signal,
        }),
      );
    if (!response) return error(503);
    const headersMs = performance.now() - serviceStarted;
    // Rolling rollback compatibility only: the previous private entrypoint
    // returns a bodyless 404 for unknown paths. Never use cached bytes and
    // never retry on a denial, timeout, invalid receipt or provider error.
    if (!direct && response.status === 404 && response.body === null) return null;
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return error(response.status === 429 ? 429 : 503);
    }
    if (
      response.status !== 200 ||
      (direct && response.headers.get("x-cove-shelf-protocol") !== "direct-v1") ||
      response.headers.get("cache-control") !== "no-store" ||
      !response.headers.get("content-type")?.startsWith("application/json")
    ) {
      await response.body?.cancel().catch(() => {});
      return error(503);
    }
    const raw = await response.text();
    if (raw.length > 2 * presentationMaxBytes) return error(503);
    const receipt = JSON.parse(raw);
    if (
      !receipt ||
      Object.keys(receipt).sort().join("|") !== "body|country|digest|nonce|primaryId|same|schema" ||
      receipt.schema !== presentationSchema ||
      receipt.nonce !== nonce ||
      receipt.country !== country ||
      receipt.primaryId !== presentationPrimary ||
      typeof receipt.digest !== "string" ||
      !presentationDigestPattern.test(receipt.digest) ||
      typeof receipt.same !== "boolean"
    )
      return error(503);
    let html: string;
    if (receipt.same) {
      if (!cached || receipt.digest !== cached.digest || receipt.body !== null) return error(503);
      html = cached.html;
    } else {
      if (
        typeof receipt.body !== "string" ||
        new TextEncoder().encode(receipt.body).byteLength > presentationMaxBytes
      )
        return error(503);
      const dto = JSON.parse(receipt.body) as StorefrontBootstrap;
      if ((await presentationDigest(dto)) !== receipt.digest) return error(503);
      const { renderEdgeFirstPaint } = await import("./edge-first-paint-render");
      html = renderEdgeFirstPaint(dto, country);
      const bytes = new TextEncoder().encode(html).byteLength;
      if (bytes > presentationMaxBytes || bytes < 1) return error(503);
      remember(key, { digest: receipt.digest, html, bytes });
    }
    const total = performance.now() - start;
    console.info(
      JSON.stringify({
        event: "edge_first_paint_current",
        trace: nonce,
        cache: receipt.same ? "hit" : "miss",
        serviceClockMs: headersMs,
        totalClockMs: total,
      }),
    );
    return new Response(html, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-cove-performance-trace": nonce,
        ...(direct
          ? {
              "x-cove-shelf-source": response.headers.get("x-cove-shelf-source") || "unknown",
              "x-cove-frontend-source": shelfSource,
            }
          : {}),
        "server-timing": [
          ...sanitizedStorefrontBackendTiming(response.headers.get("server-timing")),
          `cove_service_headers;dur=${headersMs.toFixed(1)}`,
          `cove_edge_presentation_${receipt.same ? "hit" : "miss"};dur=0`,
          ...(direct ? ["cove_direct_shelf_v1;dur=0"] : []),
          "cove_edge_current_receipt;dur=0",
          "cove_ssr_local_rights;dur=0",
          "cove_native_thin;dur=0",
          `cove_total;dur=${total.toFixed(1)}`,
        ].join(", "),
      },
    });
  } catch {
    // A transport failure or denial cannot cause reuse of a stale positive
    // receipt or trigger another full bootstrap after the owner was called.
    return error(503);
  }
}
