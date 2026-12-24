import { canonicalAppOrigin, nativeAppClient, type NativeAppEnv } from "./native-app-api";
import { shelfSource } from "./shelf-version";

/**
 * Signed-out book and category HTML, cached in the edge data centre.
 *
 * Every request first asks the owner for the visitor's territory rights clock
 * (one cheap owner call). The clock moves on any change that decides whether a
 * title may be shown there, so a cached page is reachable only while every
 * right it was rendered under still holds. The owner can answer "uncacheable"
 * (missing trigger, time-bounded rights, QA owner), and then the page renders
 * live. A page is stored only if the clock is unchanged after it rendered.
 * The TTL bounds non-rights metadata (descriptions, popularity order).
 */
export const edgePageCacheVersion = "v1";
const BOOK = /^\/books?\/[A-Za-z0-9_-]{1,160}$/;
const CATEGORY = /^\/ebooks\/[a-z0-9][a-z0-9-]{0,80}(?:\/[a-z0-9][a-z0-9-]{0,80}){0,5}$/;
const BOOK_TTL_SECONDS = 900;
const CATEGORY_TTL_SECONDS = 300;
const MAX_HTML_BYTES = 512 * 1024;
const PRIVATE_HEADERS = [
  "authorization",
  "cookie",
  "oai-authenticated-user-id",
  "oai-authenticated-user-email",
  "x-fore-authenticated-user-id",
];

type Ctx = { waitUntil(promise: Promise<unknown>): void };
type PageCache = {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
};
export type EdgePageCacheEnv = NativeAppEnv & {
  COVE_EDGE_PAGE_CACHE?: string;
  COVE_SHELF_AUTHORITY?: unknown;
};
type ClockBody = { cacheable?: unknown; territory?: unknown; clock?: unknown; primaryMs?: unknown };
const OWNER_OBJECT = "cove-staged-legal-global-v1";

function validClock(body: ClockBody | null, country: string) {
  return !!body &&
    body.cacheable === true &&
    body.territory === country &&
    typeof body.clock === "string" &&
    /^[a-f0-9]{32}$/.test(body.clock)
    ? body.clock
    : null;
}

/**
 * The owner object's direct read: no owner Worker start on the way. Returns
 * undefined only when the live owner predates the method (rolling release),
 * so the caller falls back to the HTTP route.
 */
async function directRightsClock(
  env: EdgePageCacheEnv,
  country: string,
  trace?: string[],
): Promise<string | null | undefined> {
  const binding = env.COVE_SHELF_AUTHORITY as
    | { getByName?(name: string): { storefrontRightsClockV1(t: string): Promise<unknown> } }
    | undefined;
  if (typeof binding?.getByName !== "function") return undefined;
  const started = performance.now();
  try {
    const body = (await binding
      .getByName(OWNER_OBJECT)
      .storefrontRightsClockV1(country)) as ClockBody | null;
    trace?.push(`cove_clock_direct;dur=${(performance.now() - started).toFixed(1)}`);
    if (typeof body?.primaryMs === "number" && Number.isFinite(body.primaryMs))
      trace?.push(`cove_clock_primary;dur=${body.primaryMs.toFixed(1)}`);
    return validClock(body, country);
  } catch (error) {
    if (
      error instanceof TypeError &&
      error.message === 'The RPC receiver does not implement the method "storefrontRightsClockV1".'
    )
      return undefined;
    return null;
  }
}

export function edgePageKind(url: URL): "book" | "category" | null {
  if (url.search) return null;
  if (BOOK.test(url.pathname)) return "book";
  if (CATEGORY.test(url.pathname)) return "category";
  return null;
}

/** A complete page: the loader succeeded and the page is the one asked for. */
export function edgePageComplete(kind: "book" | "category", path: string, html: string) {
  if (kind === "book")
    return (
      html.includes('"@type":"Book"') &&
      html.includes('<link rel="canonical" href="' + canonicalAppOrigin + "/books/")
    );
  return (
    html.includes('"@type":"CollectionPage"') &&
    html.includes('<link rel="canonical" href="' + canonicalAppOrigin + path + '"/>') &&
    html.includes(",initial:$R[")
  );
}

function language(request: Request) {
  const primary = (request.headers.get("accept-language") || "").slice(0, 2).toLowerCase();
  return /^[a-z]{2}$/.test(primary) ? primary : "-";
}

async function rightsClock(
  env: EdgePageCacheEnv,
  client: { country: string; ip: string },
  signal: AbortSignal | null,
  trace?: string[],
): Promise<string | null> {
  const direct = await directRightsClock(env, client.country, trace);
  if (direct !== undefined) return direct;
  try {
    const response = await env.COVE_FRONTEND_OWNER!.fetch(
      new Request(canonicalAppOrigin + "/api/fore/storefront/rights-clock", {
        headers: {
          accept: "application/json",
          "x-cove-client-country": client.country,
          "x-cove-client-ip": client.ip,
          "cf-connecting-ip": client.ip,
          "cf-ipcountry": client.country,
        },
        ...(signal ? { signal } : {}),
      }),
    );
    // Only the owner's own numeric clock timings are passed on.
    for (const entry of (response.headers.get("server-timing") || "").split(","))
      if (/^cove_clock_[a-z]+;dur=[0-9.]{1,12}$/.test(entry.trim())) trace?.push(entry.trim());
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const body = (await response.json()) as {
      cacheable?: unknown;
      territory?: unknown;
      clock?: unknown;
    };
    return body.cacheable === true &&
      body.territory === client.country &&
      typeof body.clock === "string" &&
      /^[a-f0-9]{32}$/.test(body.clock)
      ? body.clock
      : null;
  } catch {
    return null;
  }
}

function timing(response: Response, entry: string) {
  const headers = new Headers(response.headers);
  headers.set("server-timing", [headers.get("server-timing"), entry].filter(Boolean).join(", "));
  return headers;
}

/**
 * Returns the page, from the edge cache or freshly rendered, or null when the
 * request is not a cacheable signed-out page (the caller renders normally).
 */
export async function edgeCachedPage(
  request: Request,
  env: EdgePageCacheEnv,
  ctx: Ctx | undefined,
  render: () => Promise<Response>,
  cache: PageCache | undefined = (globalThis as { caches?: { default?: PageCache } }).caches
    ?.default,
): Promise<Response | null> {
  const url = new URL(request.url);
  const kind = edgePageKind(url);
  if (
    !kind ||
    !ctx ||
    !cache ||
    env.COVE_EDGE_PAGE_CACHE !== "1" ||
    typeof env.COVE_FRONTEND_OWNER?.fetch !== "function" ||
    url.origin !== canonicalAppOrigin ||
    request.method !== "GET" ||
    PRIVATE_HEADERS.some((h) => request.headers.has(h))
  )
    return null;
  const client = nativeAppClient(request);
  if (!client) return null;
  const started = performance.now();
  const trace: string[] = [];
  const clock = await rightsClock(env, client, request.signal, trace);
  const clockMs =
    (performance.now() - started).toFixed(1) + (trace.length ? ", " + trace.join(", ") : "");
  if (!clock) {
    const response = await render();
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: timing(response, `cove_edge_page_bypass;dur=${clockMs}`),
    });
  }
  const key = new Request(
    `${canonicalAppOrigin}/__cove_edge_page/${edgePageCacheVersion}/${shelfSource}/${client.country}/${language(request)}/${clock}${url.pathname}`,
  );
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const headers = timing(hit, `cove_edge_page_hit;dur=${clockMs}`);
    const original = headers.get("x-cove-edge-cache-control");
    if (original) headers.set("cache-control", original);
    else headers.delete("cache-control");
    headers.delete("x-cove-edge-cache-control");
    headers.delete("age");
    return new Response(hit.body, { status: 200, headers });
  }
  const response = await render();
  const type = response.headers.get("content-type") || "";
  if (
    response.status !== 200 ||
    !type.startsWith("text/html") ||
    response.headers.has("set-cookie") ||
    !response.body
  )
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: timing(response, `cove_edge_page_miss;dur=${clockMs}`),
    });
  const html = await response.text();
  const headers = timing(response, `cove_edge_page_miss;dur=${clockMs}`);
  if (html.length <= MAX_HTML_BYTES && edgePageComplete(kind, url.pathname, html)) {
    const stored = new Headers(response.headers);
    stored.set("x-cove-edge-cache-control", response.headers.get("cache-control") || "");
    stored.set(
      "cache-control",
      `public, max-age=${kind === "book" ? BOOK_TTL_SECONDS : CATEGORY_TTL_SECONDS}`,
    );
    stored.delete("server-timing");
    stored.delete("x-cove-performance-trace");
    // Store only if no right changed while the page rendered; otherwise the
    // page could hold a state older than the clock it is filed under.
    ctx.waitUntil(
      rightsClock(env, client, null)
        .then((after) =>
          after === clock ? cache.put(key, new Response(html, { headers: stored })) : undefined,
        )
        .catch(() => {}),
    );
  }
  return new Response(html, { status: 200, statusText: response.statusText, headers });
}
