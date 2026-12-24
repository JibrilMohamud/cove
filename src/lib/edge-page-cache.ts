import { canonicalAppOrigin, nativeAppClient, type NativeAppEnv } from "./native-app-api";
import { shelfSource } from "./shelf-version";

/**
 * Signed-out storefront pages (book, category, author) and the public JSON
 * the browser reads while moving between them, cached in the edge data centre.
 *
 * Every request first asks the owner for the visitor's territory rights clock
 * (one cheap owner call). The clock moves on any change that decides whether a
 * title may be shown there, or to the catalogue itself, so a cached entry is
 * reachable only while every right it was rendered under still holds. The
 * owner can answer "uncacheable" (missing trigger, time-bounded rights, QA
 * owner), and then the request is served live. An entry is stored only if the
 * clock is unchanged after it rendered.
 *
 * Freshness: past its soft TTL an entry is still correct for rights (the
 * clock guarantees that), but softer data such as popularity order may have
 * moved, so it is served once more while a fresh copy renders in the
 * background (stale-while-revalidate). Misses stream to the visitor while the
 * copy for the cache is collected alongside.
 */
export const edgePageCacheVersion = "v1";
const BOOK = /^\/books?\/[A-Za-z0-9_-]{1,160}$/;
const CATEGORY = /^\/ebooks\/[a-z0-9][a-z0-9-]{0,80}(?:\/[a-z0-9][a-z0-9-]{0,80}){0,5}$/;
const AUTHOR = /^\/author\/[A-Za-z0-9_.-]{1,160}$/;
export type EdgePageKind = "book" | "category" | "author" | "json";
const SOFT_TTL_SECONDS: Record<EdgePageKind, number> = {
  book: 900,
  author: 900,
  category: 300,
  json: 300,
};
/** How long a clock-valid entry may be kept for stale-while-revalidate. */
const HARD_TTL_SECONDS = 86_400;
const MAX_BYTES = 512 * 1024;
const PRIVATE_HEADERS = [
  "authorization",
  "cookie",
  "oai-authenticated-user-id",
  "oai-authenticated-user-email",
  "x-fore-authenticated-user-id",
];

/** Catalogue filters a signed-out page can send; anything else is not cached. */
const CATALOG_PARAMS = new Set([
  "search",
  "q",
  "sort",
  "page",
  "limit",
  "currency",
  "deferCount",
  "category",
  "taxonomy",
  "topic",
  "format",
  "language",
  "languages",
  "availability",
  "minPrice",
  "maxPrice",
  "minRating",
  "minReviews",
  "rating",
  "published",
  "publishedAfter",
  "publishedBefore",
  "released",
  "added",
  "updated",
  "publisher",
  "publisherId",
  "authorId",
  "imprintId",
  "series",
  "seriesId",
  "subscription",
  "deals",
  "preorder",
  "newRelease",
  "noteworthy",
  "trending",
  "title",
]);
type JsonRoute = {
  path: RegExp;
  /** Allowed query keys, or exact required values. */
  params: Set<string> | Record<string, RegExp>;
  complete(body: Record<string, unknown>, country: string): boolean;
};
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const JSON_ROUTES: JsonRoute[] = [
  {
    path: /^\/api\/fore\/books\/[A-Za-z0-9_-]{1,160}\/presentation$/,
    params: new Set(),
    complete: (body) => isObject(body.book),
  },
  {
    path: /^\/api\/fore\/authors\/[A-Za-z0-9_.-]{1,160}$/,
    params: { view: /^presentation$/ },
    complete: (body) => isObject(body.author),
  },
  {
    path: /^\/api\/fore\/storefront\/page$/,
    params: { path: /^\/[A-Za-z0-9/_.-]{0,300}$/ },
    complete: (body) => typeof body.path === "string",
  },
  {
    path: /^\/api\/fore\/storefront\/context$/,
    params: new Set(),
    complete: (body, country) => body.rightsCountry === country,
  },
  {
    path: /^\/api\/fore\/taxonomy$/,
    params: new Set(),
    complete: (body) => Array.isArray(body.nodes),
  },
  {
    path: /^\/api\/fore\/catalog$/,
    params: CATALOG_PARAMS,
    complete: (body) => Array.isArray(body.results),
  },
];

type Target = { kind: EdgePageKind; path: string; json?: JsonRoute };

/** The cacheable resource a URL names, with its query in canonical order. */
export function edgePageTarget(url: URL): Target | null {
  if (!url.search) {
    if (BOOK.test(url.pathname)) return { kind: "book", path: url.pathname };
    if (CATEGORY.test(url.pathname)) return { kind: "category", path: url.pathname };
    if (AUTHOR.test(url.pathname)) return { kind: "author", path: url.pathname };
  }
  const json = JSON_ROUTES.find((route) => route.path.test(url.pathname));
  if (!json || url.search.length > 600) return null;
  const entries = [...url.searchParams.entries()];
  const keys = new Set(entries.map(([key]) => key));
  if (keys.size !== entries.length) return null;
  if (json.params instanceof Set) {
    const allowed = json.params;
    if (entries.some(([key, value]) => !allowed.has(key) || value.length > 200)) return null;
  } else {
    const required = json.params;
    if (
      entries.length !== Object.keys(required).length ||
      entries.some(([key, value]) => !required[key]?.test(value))
    )
      return null;
  }
  const query = new URLSearchParams(entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  return {
    kind: "json",
    path: url.pathname + (entries.length ? "?" + query.toString() : ""),
    json,
  };
}

export function edgePageKind(url: URL): EdgePageKind | null {
  return edgePageTarget(url)?.kind ?? null;
}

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

/** A complete page: the loader succeeded and the page is the one asked for. */
export function edgePageComplete(kind: Exclude<EdgePageKind, "json">, path: string, html: string) {
  if (kind === "book")
    return (
      html.includes('"@type":"Book"') &&
      html.includes('<link rel="canonical" href="' + canonicalAppOrigin + "/books/")
    );
  if (kind === "author")
    return (
      html.includes('"@type":"Person"') &&
      html.includes('<link rel="canonical" href="' + canonicalAppOrigin + path + '"/>') &&
      html.includes(',firstPage:"')
    );
  return (
    html.includes('"@type":"CollectionPage"') &&
    html.includes('<link rel="canonical" href="' + canonicalAppOrigin + path + '"/>') &&
    html.includes(",initial:$R[")
  );
}

function complete(target: Target, country: string, text: string) {
  if (!target.json)
    return edgePageComplete(target.kind as Exclude<EdgePageKind, "json">, target.path, text);
  try {
    const body: unknown = JSON.parse(text);
    return isObject(body) && !("error" in body) && target.json.complete(body, country);
  } catch {
    return false;
  }
}

function storable(target: Target, response: Response) {
  const type = response.headers.get("content-type") || "";
  return (
    response.status === 200 &&
    !!response.body &&
    !response.headers.has("set-cookie") &&
    type.startsWith(target.json ? "application/json" : "text/html")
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

// Background refreshes already running in this isolate, by cache key.
const revalidating = new Set<string>();

/**
 * Returns the page, from the edge cache or freshly rendered, or null when the
 * request is not a cacheable signed-out resource (the caller serves it).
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
  const target = edgePageTarget(url);
  if (
    !target ||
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
    `${canonicalAppOrigin}/__cove_edge_page/${edgePageCacheVersion}/${shelfSource}/${client.country}/${language(request)}/${clock}${target.path}`,
  );
  // Stores a rendered copy, only if complete and no right changed meanwhile.
  const store = async (text: string, from: Headers) => {
    if (text.length > MAX_BYTES || !complete(target, client.country, text)) return;
    if ((await rightsClock(env, client, null)) !== clock) return;
    const stored = new Headers(from);
    stored.set("x-cove-edge-cache-control", from.get("cache-control") || "");
    stored.set("cache-control", `public, max-age=${HARD_TTL_SECONDS}`);
    stored.set("x-cove-edge-stored-at", String(Date.now()));
    for (const name of [
      "server-timing",
      "x-cove-performance-trace",
      "content-length",
      "content-encoding",
    ])
      stored.delete(name);
    await cache.put(key, new Response(text, { headers: stored }));
  };
  const hit = await cache.match(key).catch(() => undefined);
  if (hit) {
    const storedAt = Number(hit.headers.get("x-cove-edge-stored-at"));
    const stale = !(Date.now() - storedAt < SOFT_TTL_SECONDS[target.kind] * 1000);
    if (stale && !revalidating.has(key.url)) {
      revalidating.add(key.url);
      ctx.waitUntil(
        render()
          .then(async (fresh) => {
            if (!storable(target, fresh)) return void (await fresh.body?.cancel());
            await store(await fresh.text(), fresh.headers);
          })
          .catch(() => {})
          .finally(() => revalidating.delete(key.url)),
      );
    }
    const headers = timing(hit, `cove_edge_page_${stale ? "stale" : "hit"};dur=${clockMs}`);
    const original = headers.get("x-cove-edge-cache-control");
    if (original) headers.set("cache-control", original);
    else headers.delete("cache-control");
    for (const name of ["x-cove-edge-cache-control", "x-cove-edge-stored-at", "age"])
      headers.delete(name);
    return new Response(hit.body, { status: 200, headers });
  }
  const response = await render();
  const headers = timing(response, `cove_edge_page_miss;dur=${clockMs}`);
  if (!storable(target, response))
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  // The visitor gets the page as it streams; the cache copy is read alongside.
  const [visitor, copy] = response.body!.tee();
  ctx.waitUntil(
    new Response(copy)
      .text()
      .then((text) => store(text, response.headers))
      .catch(() => {}),
  );
  return new Response(visitor, { status: 200, statusText: response.statusText, headers });
}
