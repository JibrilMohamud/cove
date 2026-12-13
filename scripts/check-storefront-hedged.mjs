import assert from "node:assert/strict";
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cove-storefront-hedge-"));
try {
  await build({
    entryPoints: ["src/features/fore/storefront-hedged-fetch.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: path.join(dir, "hedged.mjs"),
    logLevel: "silent",
  });
  const { hedgedStorefrontBootstrap, sanitizedStorefrontBackendTiming } = await import(
    path.join(dir, "hedged.mjs")
  );
  assert.deepEqual(
    sanitizedStorefrontBackendTiming(
      "cove_context;dur=103.1, cove_catalog;dur=200, user;desc=private, cove_rogue;dur=42, cove_bootstrap;dur=360",
    ),
    [
      "cove_backend_context;dur=103.1",
      "cove_backend_catalog;dur=200",
      "cove_backend_bootstrap;dur=360",
    ],
  );
  assert.deepEqual(sanitizedStorefrontBackendTiming("cove_catalog;dur=0;desc=secret"), []);
  assert.deepEqual(
    sanitizedStorefrontBackendTiming(
      'cove_catalog_sql;dur=2.7, cove_catalog_rows;desc="225", cove_catalog_attempts;desc="1", cove_catalog_rows;desc="secret", cove_catalog_attempts;desc="999"',
    ),
    [
      "cove_backend_catalog_sql;dur=2.7",
      'cove_backend_catalog_rows;desc="225"',
      'cove_backend_catalog_attempts;desc="1"',
    ],
  );
  assert.deepEqual(
    sanitizedStorefrontBackendTiming(
      "cove_auth;dur=1, cove_context;dur=25, cove_page;dur=10, cove_catalog;dur=30, cove_markets;dur=9, cove_limit;dur=7, cove_bootstrap;dur=40, cove_log_queued;dur=0.3, cove_api;dur=57, cove_trace;dur=777, Authorization;desc=private",
    ),
    [
      "cove_backend_auth;dur=1",
      "cove_backend_context;dur=25",
      "cove_backend_page;dur=10",
      "cove_backend_catalog;dur=30",
      "cove_backend_markets;dur=9",
      "cove_backend_limit;dur=7",
      "cove_backend_bootstrap;dur=40",
      "cove_backend_log_queued;dur=0.3",
      "cove_backend_api;dur=57",
    ],
  );
  const source = new Request("https://cove.test/api/fore/storefront/bootstrap", {
    headers: { "x-vercel-ip-country": "CA", "accept-language": "fr-CA" },
  });
  const payload = {
    context: {
      rightsCountry: "CA",
      locale: "fr-CA",
      currency: "CAD",
      availableMarkets: [],
    },
    page: { query: {}, pageType: "home" },
    catalog: { results: [{ productId: "prd_verified_1" }], count: 1 },
    catalogQuery: "search=&sort=popular&page=1&currency=CAD",
    at: Date.now(),
  };
  const verified = () =>
    Response.json(payload, { headers: { "x-cove-persistence": "remote-d1-r2" } });
  const never = (request) =>
    new Promise((resolve, reject) => {
      const onAbort = () => reject(request.signal.reason || new Error("aborted"));
      request.signal.addEventListener("abort", onAbort, { once: true });
      if (request.signal.aborted) onAbort();
    });

  let localDuplicateCalls = 0;
  const localOnly = await hedgedStorefrontBootstrap(
    source,
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 15));
      return verified();
    },
    async () => {
      localDuplicateCalls++;
      return verified();
    },
    { verifiedLocalCountry: "CA", allowAlternate: false, hedgeAfterMs: 1, timeoutMs: 500 },
  );
  assert.ok(localOnly);
  assert.equal(
    localDuplicateCalls,
    0,
    "Local authority must not duplicate an in-flight primary read",
  );
  assert.equal(
    await hedgedStorefrontBootstrap(
      new Request("https://cove.test/api/fore/storefront/bootstrap"),
      async () => verified(),
      async () => assert.fail("No alternate for local authority"),
      { verifiedLocalCountry: "US", allowAlternate: false, timeoutMs: 500 },
    ),
    null,
    "A nonempty local shelf from a different country must fail closed",
  );

  const receivedTimings = [];
  const verifiedWithTiming = () =>
    Response.json(payload, {
      headers: {
        "x-cove-persistence": "remote-d1-r2",
        "Server-Timing": "cove_context;dur=90, cove_catalog;dur=30.1, leak;desc=private",
      },
    });
  let alternateCalls = 0;
  const phases = [];
  const started = performance.now();
  const hedged = await hedgedStorefrontBootstrap(
    source,
    never,
    async (request) => {
      alternateCalls++;
      assert.equal(request.headers.get("x-vercel-ip-country"), "CA");
      assert.equal(request.headers.get("accept-language"), "fr-CA");
      return verifiedWithTiming();
    },
    {
      hedgeAfterMs: 15,
      timeoutMs: 350,
      onPhase: (...args) => phases.push(args),
      onVerifiedTimings: (_phase, timings) => receivedTimings.push(timings),
    },
  );
  assert.equal(JSON.parse(hedged).catalog.results.length, 1);
  assert.equal(alternateCalls, 1);
  assert.deepEqual(receivedTimings, [
    ["cove_backend_context;dur=90", "cove_backend_catalog;dur=30.1"],
  ]);
  assert.ok(performance.now() - started < 200, "Independent hedge must beat the cold timeout");
  assert.ok(phases.some(([phase, kind]) => phase === "alternate" && kind === "ok"));

  const productionLoader = fs.readFileSync("src/features/fore/storefront-loader.ts", "utf8");
  assert.match(
    productionLoader,
    /hedgeAfterMs: 325,/,
    "Cold SSR must start the independently rights-verified backup before the 800ms gate.",
  );

  alternateCalls = 0;
  const immediate = await hedgedStorefrontBootstrap(
    source,
    async () => verified(),
    async () => {
      alternateCalls++;
      return verified();
    },
    { hedgeAfterMs: 50, timeoutMs: 200 },
  );
  assert.ok(immediate);
  assert.equal(alternateCalls, 0, "Healthy primary does not duplicate rights queries");

  alternateCalls = 0;
  const denied = await hedgedStorefrontBootstrap(
    source,
    async () => new Response(null, { status: 403 }),
    async () => {
      alternateCalls++;
      return verified();
    },
    { hedgeAfterMs: 40, timeoutMs: 200 },
  );
  assert.equal(denied, null);
  assert.equal(alternateCalls, 0, "Explicit 403 must never fall back to a different edition");
  // Public diagnostics only carry bounded status categories. Real denial
  // remains terminal and cannot be upgraded to a rights-bearing alternate.
  for (const [status, kind, mayHedge] of [
    [401, "denied", false],
    [403, "denied", false],
    [429, "throttled", true],
    [503, "upstream_error", true],
  ]) {
    alternateCalls = 0;
    const seen = [];
    const value = await hedgedStorefrontBootstrap(
      source,
      async () => new Response(null, { status }),
      async () => {
        alternateCalls++;
        return verified();
      },
      {
        hedgeAfterMs: 40,
        timeoutMs: 200,
        onHttpFailure: (phase, category) => seen.push([phase, category]),
      },
    );
    assert.deepEqual(seen, [["primary", kind]]);
    assert.equal(alternateCalls, mayHedge ? 1 : 0);
    assert.equal(Boolean(value), mayHedge);
  }

  alternateCalls = 0;
  const denialWithBadCleanup = await hedgedStorefrontBootstrap(
    source,
    async () =>
      new Response(
        new ReadableStream({
          cancel() {
            throw new Error("Stream cleanup unavailable");
          },
        }),
        { status: 403 },
      ),
    async () => {
      alternateCalls++;
      return verified();
    },
    { hedgeAfterMs: 10, timeoutMs: 100 },
  );
  assert.equal(denialWithBadCleanup, null);
  assert.equal(alternateCalls, 0, "A failed stream cancellation cannot override live 403");

  for (const response of [
    () => Response.json(payload),
    () =>
      Response.json(
        { ...payload, context: { ...payload.context, rightsCountry: "US" } },
        { headers: { "x-cove-persistence": "remote-d1-r2" } },
      ),
    () =>
      Response.json(
        { ...payload, catalog: { ...payload.catalog, results: [] } },
        { headers: { "x-cove-persistence": "remote-d1-r2" } },
      ),
  ]) {
    const value = await hedgedStorefrontBootstrap(source, never, async () => response(), {
      hedgeAfterMs: 5,
      timeoutMs: 60,
    });
    assert.equal(value, null, "Invalid or unsigned alternate must not publish books");
  }

  // A successful local, territory-verified lean query can prove a lawful
  // empty shelf; a missing result or empty remote response remains invalid.
  const empty = {
    ...payload,
    catalog: { results: [], count: 0, next: null, preview: true },
  };
  for (const [country, body, timing, accepted] of [
    ["CA", empty, "cove_lean;dur=0.0", true],
    ["US", empty, "cove_lean;dur=0.0", false],
    ["CA", empty, "", false],
    ["CA", { ...empty, catalog: { ...empty.catalog, count: 1 } }, "cove_lean;dur=0", false],
    ["CA", { ...empty, catalog: { ...empty.catalog, next: "/page2" } }, "cove_lean;dur=0", false],
  ]) {
    const local = await hedgedStorefrontBootstrap(
      source,
      async () => Response.json(body, { headers: { "server-timing": timing } }),
      async () => new Response(null, { status: 503 }),
      { verifiedLocalCountry: country, hedgeAfterMs: 5, timeoutMs: 100 },
    );
    assert.equal(Boolean(local), accepted);
  }

  const withoutCountry = new Headers(source.headers);
  withoutCountry.delete("x-vercel-ip-country");
  alternateCalls = 0;
  assert.equal(
    await hedgedStorefrontBootstrap(
      new Request(source, { headers: withoutCountry }),
      never,
      async () => {
        alternateCalls++;
        return verified();
      },
      { hedgeAfterMs: 5, timeoutMs: 60 },
    ),
    null,
  );
  assert.equal(alternateCalls, 0, "Unknown visitor country must not cross proxy boundary");
  alternateCalls = 0;
  const unassertedSuccess = await hedgedStorefrontBootstrap(
    new Request(source, { headers: withoutCountry }),
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      return verified();
    },
    async () => {
      alternateCalls++;
      return verified();
    },
    { hedgeAfterMs: 5, timeoutMs: 100 },
  );
  assert.ok(unassertedSuccess, "An ordinary first request may complete without a country header");
  assert.equal(alternateCalls, 0);

  // A cold timeout must report whether legal country proof permitted a hedge.
  const coldDeadline = [];
  assert.equal(
    await hedgedStorefrontBootstrap(source, never, never, {
      hedgeAfterMs: 5,
      timeoutMs: 50,
      onDeadline: (state) => coldDeadline.push(state),
    }),
    null,
  );
  assert.deepEqual(coldDeadline, [
    {
      countryAsserted: true,
      primaryCompleted: false,
      alternateStarted: true,
      alternateCompleted: false,
    },
  ]);
  const unknownDeadline = [];
  assert.equal(
    await hedgedStorefrontBootstrap(
      new Request(source, { headers: withoutCountry }),
      never,
      never,
      {
        hedgeAfterMs: 5,
        timeoutMs: 30,
        onDeadline: (state) => unknownDeadline.push(state),
      },
    ),
    null,
  );
  assert.equal(unknownDeadline.length, 1);
  assert.equal(unknownDeadline[0].countryAsserted, false);
  assert.equal(unknownDeadline[0].alternateStarted, false);

  const cancelled = new AbortController();
  cancelled.abort();
  assert.equal(
    await hedgedStorefrontBootstrap(
      new Request(source, { signal: cancelled.signal }),
      async () => {
        throw new Error("No network on aborted page");
      },
      async () => {
        throw new Error("No network on aborted page");
      },
    ),
    null,
  );
  // Identify only a proven D1 7429, not a guessed slowdown or opaque
  // exception message; rights still require the independent valid response.
  let overloadMarkers = 0;
  const overloaded = await hedgedStorefrontBootstrap(
    source,
    async () => {
      const error = new Error("must never enter response timing");
      error.code = 7429;
      throw error;
    },
    async () => verified(),
    {
      hedgeAfterMs: 10,
      timeoutMs: 200,
      onPrimaryD1Overload: () => {
        overloadMarkers++;
      },
    },
  );
  assert.ok(overloaded && JSON.parse(overloaded).catalog.results.length === 1);
  assert.equal(overloadMarkers, 1);
  const unrelatedFailure = await hedgedStorefrontBootstrap(
    source,
    async () => {
      throw new Error("private unknown transport failure");
    },
    async () => verified(),
    {
      hedgeAfterMs: 10,
      timeoutMs: 200,
      onPrimaryD1Overload: () => {
        overloadMarkers++;
      },
    },
  );
  assert.ok(unrelatedFailure);
  assert.equal(overloadMarkers, 1, "Only verified 7429 may produce the overload marker");
  assert.match(productionLoader, /cove_ssr_primary_d1_overload;dur=0/);
  console.log("Live-rights hedged SSR, 403, region and provenance regressions passed.");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
