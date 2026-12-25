// The edge hands its cached public JSON to the full app for an uncached page
// render; the full app uses it only under the rights clock it reads itself.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "edge-data-"));
try {
  const bundle = async (entry, name) => {
    const outfile = join(dir, name);
    await build({
      entryPoints: [entry],
      define: { __COVE_SHELF_SOURCE__: JSON.stringify("abc123") },
      outfile,
      bundle: true,
      format: "esm",
      platform: "neutral",
      logLevel: "error",
    });
    return import(pathToFileURL(outfile).href);
  };
  const edge = await bundle("src/lib/edge-page-cache.ts", "edge.mjs");
  const app = await bundle("src/lib/edge-data.server.ts", "app.mjs");
  const { EDGE_DATA_HEADER, edgeCachedPage, forgetRightsClocks, withEdgeData, decodeEdgeData } =
    edge;
  const { trustedEdgeData, forgetEdgeDataClocks } = app;

  const store = new Map();
  const cache = {
    async match(req) {
      const hit = store.get(req.url);
      return hit ? new Response(hit.body, { headers: hit.headers }) : undefined;
    },
    async put(req, res) {
      store.set(req.url, { body: await res.text(), headers: new Headers(res.headers) });
    },
  };
  const owner = { clock: "a".repeat(32), reads: 0 };
  const env = {
    COVE_EDGE_PAGE_CACHE: "1",
    COVE_FRONTEND_OWNER: {
      async fetch(req) {
        owner.reads++;
        return Response.json({
          cacheable: true,
          territory: req.headers.get("x-cove-client-country"),
          clock: owner.clock,
        });
      },
    },
  };
  const request = (path, { country = "US", headers = {} } = {}) => {
    const r = new Request("https://www.covereads.com" + path, {
      headers: { "cf-connecting-ip": "203.0.113.7", "accept-language": "en-US", ...headers },
    });
    Object.defineProperty(r, "cf", { value: { country } });
    return r;
  };
  let pending = [];
  const ctx = { waitUntil: (p) => pending.push(p) };
  const settle = async () => {
    await Promise.all(pending);
    pending = [];
  };
  const book = { book: { id: "84", title: "Frankenstein" } };
  const presentation = "/api/fore/books/84/presentation";
  // The edge caches the JSON as a browser navigation would.
  const cacheJson = async (path, body, country = "US") => {
    forgetRightsClocks();
    const res = await edgeCachedPage(
      request(path, { country }),
      env,
      ctx,
      async () => Response.json(body),
      cache,
    );
    await res.text();
    await settle();
  };
  const forwarded = async (r, opts = {}) => {
    forgetRightsClocks();
    const out = await withEdgeData(r, opts.env ?? env, ctx, cache);
    await settle();
    return out;
  };
  const appEnv = (country = "US") => ({
    ...env,
    COVE_NATIVE_CLIENT: { country, ip: "203.0.113.7" },
  });
  const use = async (r, path = presentation, country = "US") => {
    forgetEdgeDataClocks();
    return trustedEdgeData(r, appEnv(country), path);
  };

  // A client can never send the hand-over header through the edge.
  const forged = Buffer.from(
    JSON.stringify([{ p: presentation, c: owner.clock, t: "US", b: '{"book":{"id":"evil"}}' }]),
  ).toString("base64url");
  for (const path of ["/book/84", "/library", "/api/fore/catalog", "/"]) {
    const out = await forwarded(request(path, { headers: { [EDGE_DATA_HEADER]: forged } }));
    assert.equal(out.headers.has(EDGE_DATA_HEADER), false, path);
    assert.equal(out.cf?.country, "US", "the visitor's country travels on " + path);
  }
  // Nothing cached yet: the request is passed on untouched.
  const plain = request("/book/84");
  assert.equal(await forwarded(plain), plain);

  // Cached JSON is handed over, stamped with the clock it was stored under.
  await cacheJson(presentation, book);
  const handed = await forwarded(request("/book/84"));
  const entries = decodeEdgeData(handed.headers.get(EDGE_DATA_HEADER));
  assert.deepEqual(
    entries.map((e) => [e.p, e.c, e.t]),
    [[presentation, owner.clock, "US"]],
  );
  assert.deepEqual(await use(handed), book, "the full app uses it under its own clock");
  // /books/<id> reads the same presentation.
  await cacheJson("/api/fore/books/prd_x/presentation", book);
  assert.ok((await forwarded(request("/books/prd_x"))).headers.has(EDGE_DATA_HEADER));
  // Authors hand over their presentation.
  await cacheJson("/api/fore/authors/mary-shelley?view=presentation", { author: { id: "a" } });
  const author = await forwarded(request("/author/mary-shelley"));
  assert.deepEqual(await use(author, "/api/fore/authors/mary-shelley?view=presentation"), {
    author: { id: "a" },
  });

  // The full app reads the clock itself: once it has moved, the entry is not
  // used, even though the edge stamped it with the clock it was stored under.
  owner.clock = "b".repeat(32);
  assert.equal(await use(handed), undefined);
  owner.clock = "a".repeat(32);
  // ...and a reading is reused for at most a few seconds.
  forgetEdgeDataClocks();
  const reads = owner.reads;
  assert.deepEqual(await trustedEdgeData(handed, appEnv(), presentation), book);
  assert.deepEqual(await trustedEdgeData(handed, appEnv(), presentation), book);
  assert.equal(owner.reads - reads, 1, "one clock read serves a burst");

  // Only the same read, for the same territory, with a complete answer.
  assert.equal(await use(handed, "/api/fore/books/85/presentation"), undefined);
  assert.equal(await use(handed, presentation, "GB"), undefined);
  const incomplete = Buffer.from(
    JSON.stringify([{ p: presentation, c: owner.clock, t: "US", b: '{"error":"x"}' }]),
  ).toString("base64url");
  assert.equal(
    await use(new Request("https://x/book/84", { headers: { [EDGE_DATA_HEADER]: incomplete } })),
    undefined,
  );
  for (const bad of ["%%%", "e30", "W10", Buffer.from("[1,2]").toString("base64url")])
    assert.equal(
      await use(new Request("https://x/book/84", { headers: { [EDGE_DATA_HEADER]: bad } })),
      undefined,
      bad,
    );
  assert.equal(await use(new Request("https://x/book/84")), undefined);
  assert.equal(await trustedEdgeData(handed, env, presentation), undefined, "no client, no data");

  // Another territory's or language's cache entry is never handed over.
  assert.equal(
    (await forwarded(request("/book/84", { country: "GB" }))).headers.has(EDGE_DATA_HEADER),
    false,
  );
  assert.equal(
    (await forwarded(request("/book/84", { headers: { "accept-language": "fr-FR" } }))).headers.has(
      EDGE_DATA_HEADER,
    ),
    false,
  );
  // Signed-in requests and a disabled cache get nothing.
  assert.equal(
    (await forwarded(request("/book/84", { headers: { cookie: "s=1" } }))).headers.has(
      EDGE_DATA_HEADER,
    ),
    false,
  );
  assert.equal(
    (
      await forwarded(request("/book/84"), { env: { ...env, COVE_EDGE_PAGE_CACHE: "0" } })
    ).headers.has(EDGE_DATA_HEADER),
    false,
  );
  // Past its soft TTL the JSON may be out of date: not handed over.
  for (const [key, hit] of store)
    if (key.endsWith(presentation)) hit.headers.set("x-cove-edge-stored-at", "1");
  assert.equal((await forwarded(request("/book/84"))).headers.has(EDGE_DATA_HEADER), false);
  console.log(
    "PASS: edge data is handed over only as cached, and used only under the app's own clock",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
