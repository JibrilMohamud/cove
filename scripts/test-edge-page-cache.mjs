// Signed-out book, category and author HTML, and the public catalogue JSON
// the browser reads between pages, are reused only under the owner's current
// territory rights clock, and only when they rendered completely.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "edge-page-cache-"));
try {
  const out = join(dir, "edge-page-cache.mjs");
  await build({
    entryPoints: ["src/lib/edge-page-cache.ts"],
    define: { __COVE_SHELF_SOURCE__: JSON.stringify("abc123") },
    outfile: out,
    bundle: true,
    format: "esm",
    platform: "neutral",
    logLevel: "error",
  });
  const { edgeCachedPage, edgePageKind, forgetRightsClocks } = await import(
    pathToFileURL(out).href
  );

  const bookHtml =
    '<html><head><link rel="canonical" href="https://www.covereads.com/books/prd_x"/>' +
    '<script type="application/ld+json">{"@type":"Book"}</script></head></html>';
  const categoryHtml = (path, initial = true) =>
    `<html><head><link rel="canonical" href="https://www.covereads.com${path}"/>` +
    '<script type="application/ld+json">{"@type":"CollectionPage"}</script></head>' +
    `<script>l:$R[14]={seo:$R[15]={},initial:${initial ? "$R[24]={context:1}" : "null"}}</script></html>`;

  // Pages and the colo's remembered rights clocks are kept apart.
  const store = new Map();
  const clockStore = new Map();
  const where = (req) => (req.url.includes("/__cove_edge_clock/") ? clockStore : store);
  const cache = {
    async match(req) {
      const hit = where(req).get(req.url);
      return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
    },
    async put(req, res) {
      assert.match(res.headers.get("cache-control"), /^public, max-age=\d+$/);
      where(req).set(req.url, { body: await res.text(), headers: new Headers(res.headers) });
    },
  };
  // Most checks below read the clock on every request; the memo has its own.
  const forget = () => {
    forgetRightsClocks();
    clockStore.clear();
  };
  const owner = { clock: "a".repeat(32), cacheable: true, calls: [] };
  const env = {
    COVE_EDGE_PAGE_CACHE: "1",
    COVE_FRONTEND_OWNER: {
      async fetch(req) {
        owner.calls.push(req);
        const country = req.headers.get("x-cove-client-country");
        if (owner.fail) return new Response("no", { status: 503 });
        return Response.json(
          owner.cacheable
            ? { cacheable: true, territory: country, clock: owner.clock }
            : { cacheable: false, territory: country, reason: "timed_rights" },
        );
      },
    },
  };
  const page = (path, { country = "US", headers = {} } = {}) => {
    const request = new Request("https://www.covereads.com" + path, {
      headers: { "cf-connecting-ip": "203.0.113.7", ...headers },
    });
    Object.defineProperty(request, "cf", { value: { country } });
    return request;
  };
  let pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const settle = async () => {
    await Promise.all(pending);
    pending = [];
  };
  let renders = 0;
  let html = bookHtml;
  let renderHeaders = { "content-type": "text/html; charset=utf-8" };
  let onRender = null;
  const render = async () => {
    renders++;
    if (onRender) onRender();
    return new Response(html, { status: 200, headers: renderHeaders });
  };
  const run = async (request, opts = {}) => {
    if (!opts.memo) forget();
    const res = await edgeCachedPage(
      request,
      opts.env ?? env,
      "ctx" in opts ? opts.ctx : ctx,
      render,
      cache,
    );
    if (res) res.text_ = await res.text();
    await settle();
    return res;
  };

  assert.equal(edgePageKind(new URL("https://www.covereads.com/book/1342")), "book");
  assert.equal(edgePageKind(new URL("https://www.covereads.com/books/prd_abc")), "book");
  assert.equal(
    edgePageKind(new URL("https://www.covereads.com/ebooks/fiction/classics")),
    "category",
  );
  for (const p of [
    "/?ref=x",
    "/book/1342?x=1",
    "/library",
    "/book/1342/read",
    "/ebooks/Fiction",
    "/books/",
  ])
    assert.equal(edgePageKind(new URL("https://www.covereads.com" + p)), null, p);

  // Miss, stored after the clock is confirmed unchanged, then a hit with no render.
  let res = await run(page("/book/1342"));
  assert.equal(res.status, 200);
  assert.equal(res.text_, bookHtml);
  assert.match(res.headers.get("server-timing"), /cove_edge_page_miss/);
  assert.equal(renders, 1);
  assert.equal(store.size, 1);
  const [key] = store.keys();
  assert.match(key, /\/__cove_edge_page\/v2\/US\/-\/a{32}\/book\/1342$/);
  assert.equal([...store.values()][0].headers.get("x-cove-edge-build"), "abc123");
  const clockRequest = owner.calls[0];
  assert.equal(new URL(clockRequest.url).pathname, "/api/fore/storefront/rights-clock");
  assert.equal(clockRequest.headers.get("x-cove-client-country"), "US");
  assert.equal(clockRequest.headers.get("x-cove-client-ip"), "203.0.113.7");
  assert.equal(owner.calls.length, 2, "the clock is re-read before storing");
  res = await run(page("/book/1342"));
  assert.equal(renders, 1, "hit served without rendering");
  assert.equal(res.text_, bookHtml);
  assert.match(res.headers.get("server-timing"), /cove_edge_page_hit/);
  assert.equal(res.headers.get("cache-control"), null, "browser caching unchanged");
  assert.equal(res.headers.get("x-cove-edge-cache-control"), null);

  // A rights change moves the clock: the old page is unreachable.
  owner.clock = "b".repeat(32);
  await run(page("/book/1342"));
  assert.equal(renders, 2);
  // Another territory or language never shares a page.
  await run(page("/book/1342", { country: "AU" }));
  assert.equal(renders, 3);
  await run(page("/book/1342", { headers: { "accept-language": "fr-FR" } }));
  assert.equal(renders, 4);
  await run(page("/book/1342", { country: "AU" }));
  assert.equal(renders, 4, "AU hit");

  // A right that changes while the page renders: the page is not stored.
  store.clear();
  onRender = () => (owner.clock = "c".repeat(32));
  await run(page("/book/1342"));
  onRender = null;
  assert.equal(store.size, 0);

  // Uncacheable or unavailable clock: rendered live, nothing stored.
  owner.cacheable = false;
  res = await run(page("/book/1342"));
  assert.match(res.headers.get("server-timing"), /cove_edge_page_bypass/);
  owner.cacheable = true;
  owner.fail = true;
  res = await run(page("/book/1342"));
  assert.equal(res.status, 200);
  assert.match(res.headers.get("server-timing"), /cove_edge_page_bypass/);
  owner.fail = false;
  assert.equal(store.size, 0);

  // Signed-in, query, non-GET, unknown country, no context, switched off: not handled.
  for (const headers of [
    { cookie: "sb=1" },
    { authorization: "Bearer x" },
    { "x-fore-authenticated-user-id": "u" },
  ])
    assert.equal(await run(page("/book/1342", { headers })), null);
  assert.equal(await run(page("/book/1342?ref=x")), null);
  assert.equal(await run(page("/book/1342", { country: "XX" })), null);
  assert.equal(await run(page("/book/1342"), { ctx: undefined }), null);
  assert.equal(await run(page("/book/1342"), { env: { ...env, COVE_EDGE_PAGE_CACHE: "0" } }), null);
  const head = new Request("https://www.covereads.com/book/1342", {
    method: "HEAD",
    headers: { "cf-connecting-ip": "203.0.113.7" },
  });
  Object.defineProperty(head, "cf", { value: { country: "US" } });
  assert.equal(await run(head), null);
  const candidate = new Request(
    "https://cove-app-production.cove-jibrilmohamud.workers.dev/book/1342",
    { headers: { "cf-connecting-ip": "203.0.113.7" } },
  );
  Object.defineProperty(candidate, "cf", { value: { country: "US" } });
  assert.equal(await run(candidate), null);

  // Incomplete or personal renders are never stored.
  for (const [label, body, headers] of [
    ["book without its loader data", "<html><title>Cove</title></html>", {}],
    ["cookie-setting page", bookHtml, { "set-cookie": "a=1" }],
    ["non-HTML", bookHtml, { "content-type": "application/json" }],
  ]) {
    html = body;
    renderHeaders = { "content-type": "text/html; charset=utf-8", ...headers };
    await run(page("/book/1342"));
    assert.equal(store.size, 0, label);
  }
  renderHeaders = { "content-type": "text/html; charset=utf-8" };
  html = bookHtml;

  // Categories: complete shelf and the canonical address only.
  html = categoryHtml("/ebooks/fiction/classics", false);
  await run(page("/ebooks/fiction/classics"));
  assert.equal(store.size, 0, "category without its first shelf");
  html = categoryHtml("/ebooks/fiction/classics");
  await run(page("/ebooks/classics"));
  assert.equal(store.size, 0, "short address is not the canonical page");
  await run(page("/ebooks/fiction/classics"));
  assert.equal(store.size, 1);
  const stored = [...store.values()][0];
  assert.equal(stored.headers.get("cache-control"), "public, max-age=86400");
  assert.match(stored.headers.get("x-cove-edge-stored-at"), /^\d{13}$/);
  const before = renders;
  res = await run(page("/ebooks/fiction/classics"));
  assert.equal(renders, before);
  assert.match(res.headers.get("server-timing"), /cove_edge_page_hit/);

  // Error statuses pass through untouched and are not stored.
  store.clear();
  const failing = async () =>
    new Response("down", { status: 503, headers: { "content-type": "text/html" } });
  res = await edgeCachedPage(page("/book/1342"), env, ctx, failing, cache);
  await settle();
  assert.equal(res.status, 503);
  assert.equal(store.size, 0);
  // The owner object's direct read is used first; the owner Worker route only
  // while a live owner predates the method.
  {
    store.clear();
    html = bookHtml;
    renderHeaders = { "content-type": "text/html; charset=utf-8" };
    const direct = { calls: [], answer: null, error: null };
    const object = {
      async storefrontRightsClockV1(territory) {
        direct.calls.push(territory);
        if (direct.error) throw direct.error;
        return direct.answer?.(territory);
      },
    };
    const directEnv = {
      ...env,
      COVE_SHELF_AUTHORITY: {
        getByName(name) {
          assert.equal(name, "cove-staged-legal-global-v1");
          return object;
        },
      },
    };
    direct.answer = (territory) => ({
      cacheable: true,
      territory,
      clock: "d".repeat(32),
      primaryMs: 31,
    });
    owner.calls.length = 0;
    res = await run(page("/book/1342"), { env: directEnv });
    assert.equal(owner.calls.length, 0, "no owner Worker call on the direct path");
    assert.deepEqual(direct.calls, ["US", "US"], "clock read before and after render");
    assert.match(
      res.headers.get("server-timing"),
      /cove_clock_direct;dur=[0-9.]+, cove_clock_primary;dur=31\.0/,
    );
    assert.match([...store.keys()][0], /\/d{32}\/book\/1342$/);
    const rendered = renders;
    res = await run(page("/book/1342"), { env: directEnv });
    assert.equal(renders, rendered, "hit through the direct clock");
    // An owner without the method: fall back to the owner Worker route.
    direct.error = new TypeError(
      'The RPC receiver does not implement the method "storefrontRightsClockV1".',
    );
    res = await run(page("/book/1342"), { env: directEnv });
    assert.ok(owner.calls.length > 0, "fallback to the owner Worker route");
    // A refusal, another territory's clock or a failure: rendered live, no fallback.
    for (const [label, setup] of [
      ["refused", () => ((direct.error = null), (direct.answer = () => null))],
      [
        "other territory",
        () => (
          (direct.error = null),
          (direct.answer = () => ({ cacheable: true, territory: "AU", clock: "e".repeat(32) }))
        ),
      ],
      [
        "uncacheable",
        () => (
          (direct.error = null),
          (direct.answer = (t) => ({ cacheable: false, territory: t, reason: "timed_rights" }))
        ),
      ],
      ["failure", () => (direct.error = new Error("owner overloaded"))],
    ]) {
      setup();
      store.clear();
      owner.calls.length = 0;
      res = await run(page("/book/1342"), { env: directEnv });
      assert.equal(res.status, 200, label);
      assert.match(res.headers.get("server-timing"), /cove_edge_page_bypass/, label);
      assert.equal(owner.calls.length, 0, label + ": no fallback");
      assert.equal(store.size, 0, label);
    }
  }
  // Author pages and public JSON are recognised; anything personal or
  // unlisted is not.
  const kind = (p) => edgePageKind(new URL("https://www.covereads.com" + p));
  assert.equal(kind("/author/jane-austen"), "author");
  for (const p of [
    "/api/fore/books/prd_x/presentation",
    "/api/fore/authors/jane-austen?view=presentation",
    "/api/fore/storefront/page?path=%2Febooks%2Ffiction",
    "/api/fore/storefront/context",
    "/api/fore/taxonomy",
    "/api/fore/catalog?search=austen&sort=relevance&page=1&currency=USD&deferCount=1",
  ])
    assert.equal(kind(p), "json", p);
  for (const p of [
    "/author/jane-austen?tab=posts",
    "/api/fore/authors/jane-austen",
    "/api/fore/authors/jane-austen?view=presentation&x=1",
    "/api/fore/books/prd_x/detail",
    "/api/fore/account",
    "/api/fore/storefront/context?x=1",
    "/api/fore/storefront/page?path=%2Febooks&path=%2Fx",
    "/api/fore/catalog?library=1",
    "/api/fore/catalog?visitor=abc",
    "/api/fore/catalog?territory=AU",
    "/api/fore/catalog?search=a&search=b",
    "/api/fore/catalog?search=" + "x".repeat(201),
  ])
    assert.equal(kind(p), null, p);

  store.clear();
  // Author pages: complete, at their canonical address, with the first books.
  const authorHtml = (canonical, firstPage = true) =>
    `<html><head><link rel="canonical" href="https://www.covereads.com${canonical}"/>` +
    '<script type="application/ld+json">{"@type":"Person"}</script></head>' +
    `<script>$R[3]={seo:$R[4]={},firstPage:${firstPage ? '"{}"' : "null"}}</script></html>`;
  html = authorHtml("/author/jane-austen", false);
  await run(page("/author/jane-austen"));
  assert.equal(store.size, 0, "author page without its first books");
  html = authorHtml("/author/jane-austen");
  await run(page("/author/con_name_123"));
  assert.equal(store.size, 0, "an alias address is not the canonical author page");
  await run(page("/author/jane-austen"));
  assert.equal(store.size, 1, "complete author page stored");

  // Public JSON: complete bodies only, keyed by the canonical query.
  store.clear();
  renderHeaders = { "content-type": "application/json" };
  html = JSON.stringify({ results: [{ id: 1 }], count: 1 });
  let before2 = renders;
  await run(page("/api/fore/catalog?sort=popular&search=austen"));
  await run(page("/api/fore/catalog?search=austen&sort=popular"));
  assert.equal(renders, before2 + 1, "the same query in another order is the same entry");
  assert.match([...store.keys()][0], /\/api\/fore\/catalog\?search=austen&sort=popular$/);
  for (const [label, path, body, headers] of [
    ["an error body", "/api/fore/catalog?page=2", { error: "unavailable" }, {}],
    ["a body without results", "/api/fore/catalog?page=3", { count: 0 }, {}],
    ["HTML for a JSON route", "/api/fore/taxonomy", { nodes: [] }, { "content-type": "text/html" }],
    ["another country's context", "/api/fore/storefront/context", { rightsCountry: "AU" }, {}],
    ["a presentation without its book", "/api/fore/books/prd_y/presentation", {}, {}],
  ]) {
    store.clear();
    html = JSON.stringify(body);
    renderHeaders = { "content-type": "application/json", ...headers };
    await run(page(path));
    assert.equal(store.size, 0, label);
  }
  store.clear();
  html = JSON.stringify({ rightsCountry: "US", locale: "en-US" });
  renderHeaders = { "content-type": "application/json; charset=utf-8" };
  await run(page("/api/fore/storefront/context"));
  assert.equal(store.size, 1, "this country's context is stored");

  // Stale-while-revalidate: past its soft TTL a clock-valid entry is served at
  // once, and one background render (not one per request) refreshes it.
  const realNow = Date.now;
  try {
    store.clear();
    html = bookHtml;
    renderHeaders = { "content-type": "text/html; charset=utf-8" };
    await run(page("/book/1342"));
    const firstStoredAt = [...store.values()][0].headers.get("x-cove-edge-stored-at");
    before2 = renders;
    Date.now = () => realNow() + 901_000;
    html = bookHtml.replace("</head>", "<meta name=fresh></head>");
    const first = await edgeCachedPage(page("/book/1342"), env, ctx, render, cache);
    const second = await edgeCachedPage(page("/book/1342"), env, ctx, render, cache);
    assert.match(first.headers.get("server-timing"), /cove_edge_page_stale/);
    assert.equal(await first.text(), bookHtml, "the stale page is served at once");
    assert.equal(await second.text(), bookHtml);
    await settle();
    assert.equal(renders, before2 + 1, "one background refresh");
    const refreshed = [...store.values()][0];
    assert.match(refreshed.body, /<meta name=fresh>/);
    assert.notEqual(refreshed.headers.get("x-cove-edge-stored-at"), firstStoredAt);
    res = await run(page("/book/1342"));
    assert.match(res.headers.get("server-timing"), /cove_edge_page_hit/);
    assert.match(res.text_, /<meta name=fresh>/);
    // A refresh that renders under a moved clock is not stored.
    Date.now = () => realNow() + 2_000_000;
    onRender = () => (owner.clock = "f".repeat(32));
    html = bookHtml.replace("</head>", "<meta name=newer></head>");
    await run(page("/book/1342"));
    onRender = null;
    assert.ok(![...store.values()].some((e) => e.body.includes("newer")));
  } finally {
    Date.now = realNow;
  }

  // A miss streams: the visitor's response arrives before the page finishes.
  {
    store.clear();
    let controller;
    const stream = new ReadableStream({ start: (c) => (controller = c) });
    const streaming = async () =>
      new Response(stream, { status: 200, headers: { "content-type": "text/html" } });
    const response = await Promise.race([
      edgeCachedPage(page("/book/84"), env, ctx, streaming, cache),
      new Promise((resolve) => setTimeout(() => resolve("blocked"), 500)),
    ]);
    assert.notEqual(response, "blocked", "the response does not wait for the whole page");
    const encoder = new TextEncoder();
    controller.enqueue(encoder.encode(bookHtml.slice(0, 40)));
    controller.enqueue(encoder.encode(bookHtml.slice(40)));
    controller.close();
    assert.equal(await response.text(), bookHtml);
    await settle();
    assert.equal(store.size, 1, "the streamed page is stored once complete");
  }

  // The home page, listings and searches.
  {
    const kind = (p) => edgePageKind(new URL("https://www.covereads.com" + p));
    assert.equal(kind("/"), "home");
    for (const p of ["/bestsellers", "/deals", "/new-releases", "/trending", "/search?q=austen"])
      assert.equal(kind(p), "list", p);
    for (const p of [
      "/bestsellers?page=2",
      "/search",
      "/search?q=",
      "/search?q=%20",
      "/search?q=a&sort=price",
      "/search?q=a&q=b",
      "/search?q=" + "x".repeat(101),
      "/store",
      "/library",
    ])
      assert.equal(kind(p), null, p);

    const homeHtml = (shelf = true) =>
      '<!doctype html><html><head><link rel="canonical" href="https://www.covereads.com/"></head>' +
      `<body>${shelf ? '<a href="/books/prd_a">A</a>' : ""}` +
      '<script>document.documentElement.dataset.coveClientReady = "true";</script></body></html>';
    store.clear();
    for (const [label, body] of [
      ["home without its shelf", homeHtml(false)],
      ["home cut short", homeHtml().slice(0, -20)],
      ["framework fallback", "<html><title>Cove</title></html>"],
    ]) {
      html = body;
      await run(page("/"));
      assert.equal(store.size, 0, label);
    }
    html = homeHtml();
    await run(page("/", { headers: { "accept-language": "en-US,en;q=0.9" } }));
    assert.equal(store.size, 1);
    assert.match([...store.keys()][0], /\/US\/h[0-9a-f]{16}\/[0-9a-f]{32}\/$/);
    let r = renders;
    await run(page("/", { headers: { "accept-language": "en-US,en;q=0.9" } }));
    assert.equal(renders, r, "home hit");
    await run(page("/", { headers: { "accept-language": "en-GB,en;q=0.9" } }));
    assert.equal(renders, r + 1, "the home page is keyed by the whole language header");

    const listHtml = (initial) =>
      `<html><script>l:$R[3]={listInitial:${initial ? "$R[4]={context:1}" : "null"}}</script></html>`;
    store.clear();
    html = listHtml(false);
    await run(page("/bestsellers"));
    assert.equal(store.size, 0, "listing without its first shelf");
    html = listHtml(true);
    await run(page("/bestsellers"));
    await run(page("/search?q=jane%20austen"));
    assert.equal(store.size, 2);
    assert.ok([...store.keys()].some((k) => k.endsWith("/search?q=jane+austen")));
    r = renders;
    await run(page("/search?q=jane+austen"));
    assert.equal(renders, r, "one entry per search term, however it is encoded");
  }

  // A release: pages from the previous build are served once more, then
  // replaced by this build's render.
  {
    store.clear();
    html = bookHtml;
    renderHeaders = { "content-type": "text/html; charset=utf-8" };
    await run(page("/book/11"));
    const [k] = store.keys();
    store.get(k).headers.set("x-cove-edge-build", "previous");
    const r = renders;
    html = bookHtml.replace("</head>", "<meta name=release></head>");
    const res2 = await run(page("/book/11"));
    assert.match(res2.headers.get("server-timing"), /cove_edge_page_stale/);
    assert.equal(res2.text_, bookHtml, "the previous build's page, at once");
    assert.equal(res2.headers.get("x-cove-edge-build"), null);
    assert.equal(renders, r + 1, "this build renders it behind the visitor");
    assert.equal(store.get(k).headers.get("x-cove-edge-build"), "abc123");
    assert.match((await run(page("/book/11"))).text_, /<meta name=release>/);
  }

  // The remembered clock: cached pages are served without waiting for the
  // owner, within the approved staleness bound, and never stored under it.
  {
    const realNow = Date.now;
    let now = realNow();
    Date.now = () => now;
    try {
      forget();
      store.clear();
      owner.clock = "1".repeat(32);
      html = bookHtml;
      renderHeaders = { "content-type": "text/html; charset=utf-8" };
      const memo = (path = "/book/1342", country = "US") =>
        run(page(path, { country }), { memo: true });
      await memo();
      owner.calls.length = 0;
      const rendered = renders;
      res = await memo();
      assert.equal(owner.calls.length, 0, "a fresh clock is not read again");
      assert.equal(renders, rendered);
      assert.match(
        res.headers.get("server-timing"),
        /cove_edge_page_hit;dur=[0-9.]+, cove_clock_age;dur=\d+/,
      );
      // A rights change within the fresh window is not yet seen...
      owner.clock = "2".repeat(32);
      now += 4_000;
      res = await memo();
      assert.equal(owner.calls.length, 0);
      assert.equal(renders, rendered, "still the page under the remembered clock");
      // ...past it, the request is still answered at once and the clock is
      // refreshed behind it; the next request uses the new clock.
      now += 2_000;
      res = await memo();
      assert.equal(renders, rendered, "answered under the remembered clock");
      assert.equal(owner.calls.length, 1, "one background clock read");
      res = await memo();
      assert.equal(renders, rendered + 1, "the moved clock reaches the next request");
      assert.match(res.headers.get("server-timing"), /cove_edge_page_miss/);
      // Concurrent stale requests share one background read.
      owner.calls.length = 0;
      now += 6_000;
      await Promise.all([memo(), memo(), memo()]);
      assert.equal(owner.calls.length, 1, "one read for concurrent requests");
      // Past the hard bound the request waits for a new reading.
      owner.clock = "3".repeat(32);
      now += 61_000;
      owner.calls.length = 0;
      const before3 = renders;
      res = await memo();
      assert.equal(renders, before3 + 1, "a reading over a minute old is never used");
      assert.ok(owner.calls.length >= 1);
      // Another isolate in the same colo uses the colo's reading.
      forgetRightsClocks();
      owner.calls.length = 0;
      res = await memo();
      assert.equal(owner.calls.length, 0, "colo reading reused by a new isolate");
      assert.match(res.headers.get("server-timing"), /cove_edge_page_hit/);
      // Readings are per territory.
      owner.calls.length = 0;
      await memo("/book/1342", "AU");
      assert.ok(owner.calls.some((r) => r.headers.get("x-cove-client-country") === "AU"));
      // A page rendered under a remembered clock that has since moved is not stored.
      store.clear();
      owner.clock = "4".repeat(32);
      now += 1_000;
      await memo("/book/2701");
      assert.equal(store.size, 0, "stored only under the clock read after rendering");
      // An unavailable clock forgets the reading: nothing is cached meanwhile.
      now += 70_000;
      owner.fail = true;
      res = await memo();
      assert.match(res.headers.get("server-timing"), /cove_edge_page_bypass/);
      owner.fail = false;
      owner.calls.length = 0;
      await memo();
      assert.ok(owner.calls.length >= 1, "read again after a failure");
    } finally {
      Date.now = realNow;
    }
  }

  console.log(
    "PASS: edge page cache reuses only complete signed-out pages and public JSON under the current rights clock",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
