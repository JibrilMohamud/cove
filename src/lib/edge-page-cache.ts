import { canonicalAppOrigin, nativeAppClient, type NativeAppEnv } from "./native-app-api";
import { shelfSource } from "./shelf-version";
import { rightsClock, type RightsClockEnv } from "./rights-clock-reader";

/**
 * Signed-out storefront pages (the bookstore home, books, categories,
 * authors, listings and searches) and the public JSON the browser reads while
 * moving between them, cached in the edge data centre.
 *
 * Every request is keyed by the visitor's territory rights clock, as read from
 * the owner at most CLOCK_MAX_AGE_MS earlier (see currentClock). The clock moves on any change that decides whether a
 * title may be shown there, or to the catalogue itself, so a cached entry is
 * reachable only while every right it was rendered under still holds. The
 * owner can answer "uncacheable" (missing trigger, time-bounded rights, QA
 * owner), and then the request is served live. An entry is stored only if the
 * clock is unchanged after it rendered.
 *
 * Freshness: past its soft TTL an entry is still correct for rights (the
 * clock guarantees that), but softer data such as popularity order may have
 * moved, so it is served once more while a fresh copy renders in the
 * background (stale-while-revalidate). A page from an earlier release is
 * treated the same way. Misses stream to the visitor while the copy for the
 * cache is collected alongside.
 */
export const edgePageCacheVersion = "v2";
const BOOK = /^\/books?\/[A-Za-z0-9_-]{1,160}$/;
const CATEGORY = /^\/ebooks\/[a-z0-9][a-z0-9-]{0,80}(?:\/[a-z0-9][a-z0-9-]{0,80}){0,5}$/;
const AUTHOR = /^\/author\/[A-Za-z0-9_.-]{1,160}$/;
/** Bookstore listings rendered with their first shelf (see catalog-first-page). */
const LISTINGS = new Set([
  "/bestsellers",
  "/deals",
  "/new-releases",
  "/preorders",
  "/top-rated",
  "/trending",
  "/most-read",
  "/most-wishlisted",
  "/new-and-noteworthy",
]);
export type EdgePageKind = "home" | "book" | "category" | "author" | "list" | "json";
const SOFT_TTL_SECONDS: Record<EdgePageKind, number> = {
  home: 120,
  book: 900,
  author: 900,
  category: 300,
  list: 300,
  json: 300,
};
/** How long a clock-valid entry may be kept for stale-while-revalidate. */
const HARD_TTL_SECONDS = 86_400;
const MAX_BYTES = 512 * 1024;
export const PRIVATE_HEADERS = [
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
    if (url.pathname === "/") return { kind: "home", path: "/" };
    if (LISTINGS.has(url.pathname)) return { kind: "list", path: url.pathname };
    if (BOOK.test(url.pathname)) return { kind: "book", path: url.pathname };
    if (CATEGORY.test(url.pathname)) return { kind: "category", path: url.pathname };
    if (AUTHOR.test(url.pathname)) return { kind: "author", path: url.pathname };
  }
  // A search: the term alone, as typed (other filters are left to the browser).
  if (url.pathname === "/search") {
    const entries = [...url.searchParams.entries()];
    const q = url.searchParams.get("q") || "";
    return entries.length === 1 && entries[0][0] === "q" && q.trim() && q.length <= 100
      ? { kind: "list", path: "/search?" + new URLSearchParams({ q }).toString() }
      : null;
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
export type EdgePageCacheEnv = NativeAppEnv &
  RightsClockEnv & {
    COVE_EDGE_PAGE_CACHE?: string;
  };
/** A complete page: the loader succeeded and the page is the one asked for. */
export function edgePageComplete(kind: Exclude<EdgePageKind, "json">, path: string, html: string) {
  // The owner-rendered bookstore home with its live-rights shelf.
  if (kind === "home")
    return (
      html.includes('<link rel="canonical" href="' + canonicalAppOrigin + '/">') &&
      html.includes('href="/books/') &&
      html.includes("coveClientReady") &&
      html.trimEnd().endsWith("</html>")
    );
  // A listing with the first shelf its loader rendered on the server.
  if (kind === "list") return html.includes("listInitial:$R[");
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

async function language(request: Request, kind: EdgePageKind) {
  const header = request.headers.get("accept-language") || "";
  // The home page is rendered for the whole header (its locale and
  // fallbacks), so it is keyed by all of it.
  if (kind === "home") {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(header));
    return (
      "h" +
      [...new Uint8Array(digest).slice(0, 8)].map((b) => b.toString(16).padStart(2, "0")).join("")
    );
  }
  const primary = header.slice(0, 2).toLowerCase();
  return /^[a-z]{2}$/.test(primary) ? primary : "-";
}

// The clock a request waits for. Approved trade-off: a cached page may be
// served under a clock up to CLOCK_MAX_AGE_MS old, so a withdrawal reaches
// cached pages within that bound (within about CLOCK_FRESH_MS under steady
// traffic, since any older reading is refreshed in the background). A page is
// still stored only under a clock read after it rendered.
const CLOCK_FRESH_MS = 5_000;
const CLOCK_MAX_AGE_MS = 60_000;
type Reading = { clock: string; at: number };
const clocks = new Map<string, Reading>();
const clockReads = new Map<string, Promise<string | null>>();

/** Test hook: forget every remembered clock in this isolate. */
export function forgetRightsClocks() {
  clocks.clear();
  clockReads.clear();
}

function clockKey(country: string) {
  return new Request(`${canonicalAppOrigin}/__cove_edge_clock/v1/${country}`);
}

/** Reads the owner's clock now and remembers it for this isolate and colo. */
function readClock(
  env: EdgePageCacheEnv,
  client: { country: string; ip: string },
  cache: PageCache,
  ctx: Ctx,
  trace?: string[],
  fresh = false,
): Promise<string | null> {
  const running = clockReads.get(client.country);
  if (running && !fresh) return running;
  const at = Date.now();
  const read = rightsClock(env, client, null, trace)
    .then((clock) => {
      const known = clocks.get(client.country);
      if (!clock) {
        clocks.delete(client.country);
        ctx.waitUntil(
          cache
            .put(
              clockKey(client.country),
              new Response("", { headers: { "cache-control": "public, max-age=1" } }),
            )
            .catch(() => {}),
        );
        return null;
      }
      if (!known || known.at <= at) {
        clocks.set(client.country, { clock, at });
        ctx.waitUntil(
          cache
            .put(
              clockKey(client.country),
              new Response(JSON.stringify({ clock, at }), {
                headers: { "cache-control": `public, max-age=${CLOCK_MAX_AGE_MS / 1000}` },
              }),
            )
            .catch(() => {}),
        );
      }
      return clock;
    })
    .finally(() => {
      if (clockReads.get(client.country) === read) clockReads.delete(client.country);
    });
  clockReads.set(client.country, read);
  return read;
}

/**
 * The clock for this request: a recent reading from this isolate or colo when
 * there is one (refreshed in the background once it is a few seconds old),
 * otherwise a read before answering.
 */
async function currentClock(
  env: EdgePageCacheEnv,
  client: { country: string; ip: string },
  cache: PageCache,
  ctx: Ctx,
  trace: string[],
): Promise<string | null> {
  let known = clocks.get(client.country);
  if (!known) {
    const shared = await cache.match(clockKey(client.country)).catch(() => undefined);
    const body = (await shared?.json().catch(() => null)) as Reading | null;
    if (
      body &&
      typeof body.clock === "string" &&
      /^[a-f0-9]{32}$/.test(body.clock) &&
      Number.isFinite(body.at)
    ) {
      known = { clock: body.clock, at: body.at };
      const mine = clocks.get(client.country);
      if (!mine || mine.at < known.at) clocks.set(client.country, known);
    }
  }
  const age = known ? Date.now() - known.at : Infinity;
  if (known && age >= 0 && age < CLOCK_MAX_AGE_MS) {
    trace.push(`cove_clock_age;dur=${age}`);
    if (age >= CLOCK_FRESH_MS) ctx.waitUntil(readClock(env, client, cache, ctx).catch(() => null));
    return known.clock;
  }
  return readClock(env, client, cache, ctx, trace).catch(() => null);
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
  const clock = await currentClock(env, client, cache, ctx, trace);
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
    `${canonicalAppOrigin}/__cove_edge_page/${edgePageCacheVersion}/${client.country}/${await language(request, target.kind)}/${clock}${target.path}`,
  );
  // Stores a rendered copy, only if complete and no right changed meanwhile.
  const store = async (text: string, from: Headers) => {
    if (text.length > MAX_BYTES || !complete(target, client.country, text)) return;
    // Read now, not remembered: the page must have rendered under this clock.
    if ((await readClock(env, client, cache, ctx, undefined, true)) !== clock) return;
    const stored = new Headers(from);
    stored.set("x-cove-edge-cache-control", from.get("cache-control") || "");
    stored.set("cache-control", `public, max-age=${HARD_TTL_SECONDS}`);
    stored.set("x-cove-edge-stored-at", String(Date.now()));
    stored.set("x-cove-edge-build", shelfSource);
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
    // A page from an earlier release is served once more while this release
    // renders its own: the earlier release's assets stay deployed (see
    // scripts/carry-previous-assets.mjs), so the page still works.
    const stale =
      !(Date.now() - storedAt < SOFT_TTL_SECONDS[target.kind] * 1000) ||
      hit.headers.get("x-cove-edge-build") !== shelfSource;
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
    for (const name of [
      "x-cove-edge-cache-control",
      "x-cove-edge-stored-at",
      "x-cove-edge-build",
      "age",
    ])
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

// ------------------------------------------------------------ data hand-over
//
// An uncached page render reads its data from the owner (about 300-600 ms).
// The edge often holds that very data already, from visitors who moved
// between pages in the browser. For a page it is about to render, the edge
// looks the data up (never fetching it) and hands it to the full app in one
// request header. The full app uses an entry only after reading the
// territory's rights clock itself and finding the same clock the entry was
// stored under (see edge-data.server.ts). The edge removes this header from
// every incoming request, and the full app is reachable only through the edge.

export const EDGE_DATA_HEADER = "x-cove-edge-data";
/** At most this much data (raw JSON) is handed over per request. */
const EDGE_DATA_MAX_BYTES = 24 * 1024;
export type EdgeDataEntry = {
  /** The canonical JSON path, as edgePageTarget gives it. */
  p: string;
  /** The rights clock the entry was stored under. */
  c: string;
  /** The territory it was stored for. */
  t: string;
  /** The JSON text, exactly as stored. */
  b: string;
};

/** The JSON paths a page's server render reads first. */
export function edgeDataPaths(url: URL): string[] {
  if (url.search) return [];
  const book = url.pathname.match(/^\/books?\/([A-Za-z0-9_-]{1,160})$/);
  if (book) return [`/api/fore/books/${book[1]}/presentation`];
  const author = url.pathname.match(/^\/author\/([A-Za-z0-9_.-]{1,160})$/);
  if (author) return [`/api/fore/authors/${author[1]}?view=presentation`];
  return [];
}

/** The canonical cache path of a public JSON read, or null if not cacheable. */
export function edgeDataPath(path: string): string | null {
  try {
    const target = edgePageTarget(new URL(path, canonicalAppOrigin));
    return target?.kind === "json" ? target.path : null;
  } catch {
    return null;
  }
}

/** Whether JSON text is a complete answer for this path and territory. */
export function edgeDataComplete(path: string, country: string, text: string): boolean {
  const target = edgePageTarget(new URL(path, canonicalAppOrigin));
  return target?.kind === "json" && complete(target, country, text);
}

const encodeData = (entries: EdgeDataEntry[]) => {
  const bytes = new TextEncoder().encode(JSON.stringify(entries));
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
/** Reads the header back; anything malformed reads as no entries. */
export function decodeEdgeData(value: string | null): EdgeDataEntry[] {
  if (!value || value.length > EDGE_DATA_MAX_BYTES * 2 || !/^[A-Za-z0-9_-]+$/.test(value))
    return [];
  try {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    const parsed: unknown = JSON.parse(
      new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0))),
    );
    if (!Array.isArray(parsed) || parsed.length > 4) return [];
    return parsed.filter(
      (entry): entry is EdgeDataEntry =>
        isObject(entry) &&
        typeof entry.p === "string" &&
        typeof entry.c === "string" &&
        /^[a-f0-9]{32}$/.test(entry.c) &&
        typeof entry.t === "string" &&
        /^[A-Z]{2}$/.test(entry.t) &&
        typeof entry.b === "string",
    );
  } catch {
    return [];
  }
}

/**
 * The request the full app receives: the incoming one without any client
 * copy of the hand-over header, plus the edge's cached data for the page when
 * it has some. Never fetches from the owner; at worst it adds nothing.
 */
export async function withEdgeData(
  request: Request,
  env: EdgePageCacheEnv,
  ctx: Ctx | undefined,
  cache: PageCache | undefined = (globalThis as { caches?: { default?: PageCache } }).caches
    ?.default,
): Promise<Request> {
  // The visitor's country (request.cf) must travel with the request: the
  // Workers runtime copies it when given; elsewhere it is set on the copy.
  const forwarded = (headers: Headers) => {
    const cf = (request as { cf?: unknown }).cf;
    const copy = new Request(request, { headers, ...(cf ? { cf } : {}) } as RequestInit);
    if (cf && (copy as { cf?: unknown }).cf === undefined)
      Object.defineProperty(copy, "cf", { value: cf });
    return copy;
  };
  const stripped = request.headers.has(EDGE_DATA_HEADER);
  const headers = new Headers(request.headers);
  headers.delete(EDGE_DATA_HEADER);
  const url = new URL(request.url);
  const paths = request.method === "GET" ? edgeDataPaths(url) : [];
  const client = nativeAppClient(request);
  if (
    !paths.length ||
    !client ||
    !ctx ||
    !cache ||
    env.COVE_EDGE_PAGE_CACHE !== "1" ||
    url.origin !== canonicalAppOrigin ||
    PRIVATE_HEADERS.some((h) => request.headers.has(h))
  )
    return stripped ? forwarded(headers) : request;
  const entries: EdgeDataEntry[] = [];
  try {
    const clock = await currentClock(env, client, cache, ctx, []);
    if (clock) {
      const found = await Promise.all(
        paths.map(async (path) => {
          const target = edgePageTarget(new URL(path, canonicalAppOrigin));
          if (target?.kind !== "json") return null;
          const key = new Request(
            `${canonicalAppOrigin}/__cove_edge_page/${edgePageCacheVersion}/${client.country}/${await language(request, "json")}/${clock}${target.path}`,
          );
          const hit = await cache.match(key).catch(() => undefined);
          if (!hit) return null;
          const fresh =
            Date.now() - Number(hit.headers.get("x-cove-edge-stored-at")) <
            SOFT_TTL_SECONDS.json * 1000;
          const text = await hit.text();
          return fresh && complete(target, client.country, text)
            ? { p: target.path, c: clock, t: client.country, b: text }
            : null;
        }),
      );
      let size = 0;
      for (const entry of found)
        if (entry && (size += entry.b.length) <= EDGE_DATA_MAX_BYTES) entries.push(entry);
    }
  } catch {
    // The page renders as it always has.
  }
  if (!entries.length) return stripped ? forwarded(headers) : request;
  headers.set(EDGE_DATA_HEADER, encodeData(entries));
  return forwarded(headers);
}
