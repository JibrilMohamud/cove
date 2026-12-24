// Signed-out book and category HTML is reused only under the owner's current
// territory rights clock, and only when the page rendered completely.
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
  const { edgeCachedPage, edgePageKind } = await import(pathToFileURL(out).href);

  const bookHtml =
    '<html><head><link rel="canonical" href="https://www.covereads.com/books/prd_x"/>' +
    '<script type="application/ld+json">{"@type":"Book"}</script></head></html>';
  const categoryHtml = (path, initial = true) =>
    `<html><head><link rel="canonical" href="https://www.covereads.com${path}"/>` +
    '<script type="application/ld+json">{"@type":"CollectionPage"}</script></head>' +
    `<script>l:$R[14]={seo:$R[15]={},initial:${initial ? "$R[24]={context:1}" : "null"}}</script></html>`;

  const store = new Map();
  const cache = {
    async match(req) {
      const hit = store.get(req.url);
      return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
    },
    async put(req, res) {
      assert.match(res.headers.get("cache-control"), /^public, max-age=\d+$/);
      store.set(req.url, { body: await res.text(), headers: new Headers(res.headers) });
    },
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
    "/",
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
  assert.match(key, /\/__cove_edge_page\/v1\/abc123\/US\/-\/a{32}\/book\/1342$/);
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
  assert.equal(stored.headers.get("cache-control"), "public, max-age=300");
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
  console.log(
    "PASS: edge page cache reuses only complete signed-out pages under the current rights clock",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
