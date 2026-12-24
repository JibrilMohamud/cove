import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import ts from "typescript";
import { localBindings } from "./local-api.mjs";

const PROD_DB = "4bd657ac-8789-403e-a28c-93aba8d0a989";
const STAGE_DB = "ee57db5e-4e89-4c41-8b56-37d973473098";
const REAL_SNAPSHOT_DB = "15ce2ea3-17f8-4d99-9015-a78a6a3af05d";
const configPath = "wrangler.storefront-strangler.stage.jsonc";
const source = fs.readFileSync(configPath, "utf8");
function validateConfig(raw) {
  const parsed = ts.parseConfigFileTextToJson(configPath, raw);
  assert.equal(parsed.error, undefined, "Wrangler config must parse");
  const c = parsed.config;
  assert.equal(c.workers_dev, false);
  assert.equal(c.preview_urls, false);
  assert.ok(!("routes" in c) && !("route" in c));
  assert.equal(c.d1_databases?.length, 1);
  assert.equal(c.d1_databases[0].database_id, STAGE_DB);
  assert.ok(!raw.includes(PROD_DB));
  assert.ok(!c.r2_buckets && !c.kv_namespaces && !c.queues);
  assert.equal(c.services?.length, 1);
  assert.equal(c.services[0].binding, "CORE");
  assert.equal(c.vars?.COVE_SSR_STAGING, "1");
  assert.equal(c.vars?.COVE_STRANGLER_MODE, "isolated-evaluation");
  assert.equal(c.vars?.COVE_STRANGLER_EXPERIENCE, "1");
  assert.equal(c.vars?.COVE_STRANGLER_DATABASE_ID, STAGE_DB);
  assert.equal(c.ratelimits?.length, 1);
  assert.equal(c.ratelimits[0].simple.limit, 180);
}
validateConfig(source);

// The production-equivalent shadow is a distinct, unroutable service.
// Unlike the old customer config, it is wired for the exact KV/R2 v2 model
// that passed capacity tests, but remains certification=0 by construction.
const shadowPath = "wrangler.storefront-strangler.production-shadow.jsonc";
const shadowParsed = ts.parseConfigFileTextToJson(shadowPath, fs.readFileSync(shadowPath, "utf8"));
assert.equal(shadowParsed.error, undefined);
const shadow = shadowParsed.config;
assert.equal(shadow.name, "cove-fast-customer-gateway-shadow");
assert.equal(shadow.workers_dev, false);
assert.equal(shadow.preview_urls, false);
assert.ok(!shadow.routes && !shadow.route && !shadow.triggers);
assert.ok(!shadow.services && !shadow.queues);
assert.equal(shadow.vars?.COVE_STRANGLER_MODE, "customer-gateway");
assert.equal(shadow.vars?.COVE_STRANGLER_RELEASE_CERTIFIED, "0");
assert.equal(shadow.vars?.COVE_STRANGLER_READ_MODEL, "2");
assert.equal(shadow.vars?.COVE_PRESENTATION_KV_ACCELERATE, "1");
assert.equal(shadow.vars?.COVE_PRESENTATION_PREFIX, "production/current/");
assert.equal(shadow.d1_databases?.[0]?.database_id, PROD_DB);
assert.equal(shadow.r2_buckets?.[0]?.bucket_name, "cove-production-private-presentation");
assert.equal(shadow.kv_namespaces?.[0]?.id, "ecf4b257ad3c47309cd4d116746966f6");
assert.equal(shadow.vars?.COVE_FAST_RELAY_KEY, undefined);
assert.equal(shadow.ratelimits?.[0]?.simple?.limit, 180);

assert.throws(() => validateConfig(source.replace(STAGE_DB, PROD_DB)));
assert.throws(() => validateConfig(source.replace('"workers_dev": false', '"workers_dev": true')));
assert.throws(() => validateConfig(source.replace('"isolated-evaluation"', '"production"')));
assert.throws(() =>
  validateConfig(source.replace('"preview_urls": false', '"preview_urls": true')),
);
const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-strangler-m1-"));
try {
  fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
  await build({
    entryPoints: {
      worker: "src/storefront-strangler/worker.ts",
      "api.server": "src/features/fore/api.server.ts",
      "storefront-anonymous-bootstrap.server":
        "src/features/fore/storefront-anonymous-bootstrap.server.ts",
      render: "src/storefront-strangler/render.ts",
      "canonical-phase-first-paint": "src/lib/canonical-phase-first-paint.server.ts",
      "fast-country": "src/lib/fast-storefront-relay.server.ts",
      "homepage-presentation": "src/storefront-strangler/homepage-presentation.server.ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outdir: root,
    logLevel: "silent",
  });
  const worker = (await import(path.join(root, "worker.js"))).default;
  const { handleCoveApi } = await import(path.join(root, "api.server.js"));
  const { serveLeanAnonymousBootstrap } = await import(
    path.join(root, "storefront-anonymous-bootstrap.server.js")
  );
  const { renderStranglerStorefront, stranglerCover } = await import(path.join(root, "render.js"));
  const { maybeCanonicalPhaseFirstPaint } = await import(
    path.join(root, "canonical-phase-first-paint.js")
  );
  const coverFixture = {
    id: "1342",
    sourceExternalId: "1342",
    editionId: "ed_gutenberg_1342",
    formats: { "image/jpeg": "https://example.com/edition.jpg" },
  };
  assert.equal(stranglerCover(coverFixture), "/covers/thumbs/1342.webp");
  assert.equal(
    stranglerCover({ ...coverFixture, editionId: "ed_other_1342" }),
    coverFixture.formats["image/jpeg"],
  );
  assert.equal(
    stranglerCover({ ...coverFixture, uploaded: true }),
    coverFixture.formats["image/jpeg"],
  );
  assert.equal(
    stranglerCover({
      ...coverFixture,
      formats: {
        ...coverFixture.formats,
        "image/webp": "https://covers.covereads.com/epub/1342.webp",
      },
    }),
    "https://covers.covereads.com/epub/1342.webp",
  );
  // A stored, approved cover (owner cover route projected) comes from the CDN.
  assert.equal(
    stranglerCover({
      ...coverFixture,
      publicProductId: "prd_gutenberg_1342",
      formats: {
        ...coverFixture.formats,
        "image/webp": "/api/fore/books/prd_gutenberg_1342/cover",
      },
    }),
    "https://covers.covereads.com/v1/1342/480.webp",
  );
  const { signFastCountryClaim } = await import(path.join(root, "fast-country.js"));
  const { produceHomepagePresentation } = await import(path.join(root, "homepage-presentation.js"));
  let delegated = 0;
  const forwarded = [];
  const env = {
    ...localBindings(root),
    FORE_ENVIRONMENT: "production",
    COVE_SSR_STAGING: "1",
    COVE_STRANGLER_MODE: "isolated-evaluation",
    COVE_STRANGLER_EXPERIENCE: "1",
    COVE_STRANGLER_DATABASE_ID: STAGE_DB,
    COVE_SSR_STAGING_GATE_KEY: "a".repeat(64),
    COVE_STOREFRONT_READ_LIMITER: {
      async limit() {
        return { success: true };
      },
    },
    CORE: {
      async fetch(req) {
        delegated++;
        forwarded.push({
          authorization: req.headers.get("authorization"),
          cookie: req.headers.get("cookie"),
        });
        return new Response("core:" + new URL(req.url).pathname);
      },
    },
  };
  // Build the fixture via Cove's actual canonical API and production schema.
  const seeded = await handleCoveApi(
    new Request("https://cove.test/api/fore/storefront/bootstrap", {
      headers: { "cf-ipcountry": "US" },
    }),
    { ...env, FORE_ENVIRONMENT: "development", COVE_SSR_STAGING: "0" },
  );
  assert.equal(seeded.status, 200, await seeded.text());
  function request(country = "US", extra = {}, route = "/") {
    const r = new Request("https://cove.test" + route, {
      headers: {
        authorization: "Bearer " + env.COVE_SSR_STAGING_GATE_KEY,
        "cf-connecting-ip": "203.0.113.3",
        ...extra,
      },
    });
    if (country) Object.defineProperty(r, "cf", { value: { country } });
    return r;
  }
  assert.equal((await worker.fetch(new Request("https://cove.test"), env)).status, 401);
  // Exercise the actual runtime branch that hosted #27 could not enter.
  const isolatedCatalog = {
    ...env,
    COVE_STRANGLER_MODE: "isolated-real-catalog",
    COVE_STRANGLER_DATABASE_ID: REAL_SNAPSHOT_DB,
    CORE: undefined,
  };
  const realCatalogPage = await worker.fetch(request(), isolatedCatalog);
  assert.equal(realCatalogPage.status, 200);
  assert.match(await realCatalogPage.text(), /data-rights-country="US"/);
  assert.equal((await worker.fetch(new Request("https://cove.test"), isolatedCatalog)).status, 401);
  assert.equal((await worker.fetch(request("US", {}, "/checkout"), isolatedCatalog)).status, 404);
  assert.equal(
    (await worker.fetch(request("US", {}, "/api/fore/orders"), isolatedCatalog)).status,
    404,
  );
  for (const overrides of [
    { COVE_STRANGLER_DATABASE_ID: PROD_DB },
    { COVE_STRANGLER_DATABASE_ID: STAGE_DB },
    { COVE_STRANGLER_DATABASE_ID: "00000000-0000-0000-0000-000000000000" },
    { COVE_SSR_STAGING: "0" },
    { COVE_STRANGLER_RELEASE_CERTIFIED: "1" },
    { COVE_LEGAL_OWNER_STAGE_READ_ENABLED: "1" },
    { COVE_RIGHTS_OWNER_SECRET: "b".repeat(64) },
    { LEGAL_AUTHORITY: {} },
    { CORE: env.CORE },
  ]) {
    assert.equal((await worker.fetch(request(), { ...isolatedCatalog, ...overrides })).status, 503);
  }
  const realGeo = new Request("https://cove.test/__cove_geo_probe");
  Object.defineProperty(realGeo, "cf", { value: { country: "US", colo: "DFW" } });
  const realGeoResponse = await worker.fetch(realGeo, {
    ...isolatedCatalog,
    COVE_GEO_PROBE_ENABLED: "1",
    COVE_GEO_PROBE_RELEASE_SHA: "a".repeat(40),
  });
  assert.equal(realGeoResponse.status, 200);
  assert.deepEqual(await realGeoResponse.json(), {
    schema: "cove.geo-ingress.v1",
    sha: "a".repeat(40),
    colo: "DFW",
    country: "US",
  });
  const transport = await worker.fetch(request(null, {}, "/__cove_perf/transport"), {
    ...env,
    DB: {
      prepare() {
        throw Error("Transport control must not query D1");
      },
    },
  });
  assert.equal(transport.status, 200);
  assert.equal(transport.headers.get("x-cove-renderer"), "transport-control");
  assert.equal(await transport.text(), "ok");
  assert.equal((await worker.fetch(request(), { ...env, COVE_SSR_STAGING: "0" })).status, 503);
  assert.equal(
    (await worker.fetch(request(), { ...env, COVE_STRANGLER_MODE: "production" })).status,
    503,
  );
  assert.equal(
    (await worker.fetch(request(), { ...env, COVE_STRANGLER_DATABASE_ID: PROD_DB })).status,
    503,
  );
  assert.equal(
    (
      await worker.fetch(
        request(null, { "x-cove-client-country": "US", "cf-ipcountry": "US" }),
        env,
      )
    ).status,
    503,
  );
  for (const route of [
    "/library",
    "/store?search=pride",
    "/api/fore/orders",
    "/read/1342",
    "/assets/test.js",
    "/?search=pride",
  ]) {
    assert.equal(
      await (await worker.fetch(request("US", {}, route), env)).text(),
      "core:" + new URL("https://cove.test" + route).pathname,
    );
  }
  assert.ok(delegated >= 6);
  assert.equal(
    (
      await worker.fetch(request("US", {}, "/library"), {
        ...env,
        COVE_INTERNAL_CORE_STAGE_GATE_KEY: "b".repeat(64),
        CORE: {
          async fetch(req) {
            assert.equal(req.headers.get("authorization"), "Bearer " + "b".repeat(64));
            assert.notEqual(
              req.headers.get("authorization"),
              "Bearer " + env.COVE_SSR_STAGING_GATE_KEY,
            );
            return new Response("private-internal");
          },
        },
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await worker.fetch(request("US", {}, "/library"), {
        ...env,
        COVE_INTERNAL_CORE_STAGE_GATE_KEY: env.COVE_SSR_STAGING_GATE_KEY,
      })
    ).status,
    503,
    "Core key cannot reuse exposed staging credential",
  );
  assert.ok(
    forwarded.every((entry) => entry.authorization === null),
    "Stage bearer must never leave the gateway",
  );
  for (const hint of ["cookie", "oai-authenticated-user-id", "x-fore-authenticated-user-id"]) {
    assert.equal(
      await (await worker.fetch(request("US", { [hint]: "private" }), env)).text(),
      "core:/",
    );
  }
  assert.ok(
    forwarded.some((entry) => entry.cookie === "private"),
    "Existing customer session cookies must survive delegation",
  );
  const diagnostic = await worker.fetch(request("US", {}, "/__cove_perf/bootstrap"), env);
  assert.equal(diagnostic.status, 200);
  const probe = await diagnostic.json();
  assert.equal(probe.stage, "bootstrap");
  assert.equal(probe.renderer, "thin");
  assert.ok(probe.ok && probe.books > 0);
  let firstBootstrap;
  for (const country of ["US", "CA", "SA", "JP"]) {
    const result = await worker.fetch(
      request(country, {
        "x-cove-client-country": "XX",
        "cf-ipcountry": "JP",
        "x-vercel-ip-country": "CA",
      }),
      env,
    );
    assert.equal(result.status, 200, country);
    assert.match(result.headers.get("cache-control"), /no-store/);
    assert.equal(result.headers.get("x-cove-renderer"), "strangler-evaluation");
    assert.equal(result.headers.has("set-cookie"), false);
    const html = await result.text();
    assert.match(html, new RegExp('data-rights-country="' + country + '"'));
    assert.match(html, /id="thin-discovery-form"/);
    assert.match(html, /id="thin-merchandising"/);
    assert.match(html, /data-thin-filter/);
    assert.match(html, /<nav[^>]+aria-label="Main"/);
    assert.match(html, /(?:\/library|\/cart|\/orders|\/wishlist)/);
    assert.match(html, /\/api\/fore\/recommendations\/discover/);
    assert.match(html, /\/api\/fore\/merchandising/);
    assert.doesNotMatch(html, /javascript:/i);

    const current = await (
      await serveLeanAnonymousBootstrap(
        new Request("https://cove.test/api/fore/storefront/bootstrap", {
          headers: { "x-cove-client-country": country, "cf-connecting-ip": "203.0.113.3" },
        }),
        env,
      )
    ).json();
    const actual = [...html.matchAll(/data-product="([^"]*)"/g)].map((x) => x[1]);
    assert.deepEqual(
      actual,
      current.catalog.results.map((b) => b.productId),
    );
    if (country === "US") firstBootstrap = current;
  }
  // A direct Cloudflare request from the *Vercel egress* region cannot
  // authorize books for that region. The HMAC-verified client territory
  // must win, and the independently enforced primary D1 retail view remains.
  const relaySecret = "b".repeat(64);
  // Synthetic production-namespaced publication. Test data comes from the
  // fixture database, not customer production. KV holds display bytes only.
  const publication = new Map();
  const livePrefix = "production/current/";
  const producerStore = {
    async put(key, body) {
      publication.set(livePrefix + key, body);
    },
  };
  for (const market of ["US", "CA", "SA", "JP"])
    await produceHomepagePresentation(env.DB, market, producerStore);
  const privatePresentation = {
    async get(key) {
      const body = publication.get(key);
      return body === undefined ? null : { size: Buffer.byteLength(body), text: async () => body };
    },
  };
  const privateKv = {
    async get(key, options) {
      assert.deepEqual(options, { type: "text", cacheTtl: 30 });
      return publication.get(key) ?? null;
    },
  };
  const customerEnv = {
    ...env,
    COVE_SSR_STAGING: "0",
    COVE_STRANGLER_MODE: "customer-gateway",
    COVE_STRANGLER_RELEASE_CERTIFIED: "1",
    COVE_STRANGLER_DATABASE_ID: PROD_DB,
    COVE_FAST_RELAY_KEY: relaySecret,
    COVE_STRANGLER_READ_MODEL: "2",
    COVE_PRESENTATION_KV_ACCELERATE: "1",
    COVE_PRESENTATION_PREFIX: livePrefix,
    PRESENTATION: privatePresentation,
    PRESENTATION_KV: privateKv,
  };
  const relayHeaders = await signFastCountryClaim(
    {
      country: "CA",
      ip: "203.0.113.15",
      timestamp: Date.now(),
      nonce: "1".repeat(32),
    },
    relaySecret,
  );
  const relayRequest = (headers = relayHeaders, route = "/", init = {}) => {
    const signed = new Request("https://cove.test" + route, {
      ...init,
      headers,
    });
    Object.defineProperty(signed, "cf", { value: { country: "JP" } });
    return signed;
  };
  const liveSigned = await worker.fetch(relayRequest(), customerEnv);
  assert.equal(liveSigned.status, 200);
  assert.equal(liveSigned.headers.get("x-cove-renderer"), "strangler-live");
  assert.match(await liveSigned.text(), /data-rights-country="CA"/);
  // Neither an unaccelerated production gateway nor a QA namespace can be
  // promoted by setting the release flag alone.
  for (const bad of [
    { COVE_STRANGLER_READ_MODEL: "0" },
    { PRESENTATION: undefined },
    { PRESENTATION_KV: undefined },
    { COVE_PRESENTATION_KV_ACCELERATE: "0" },
    { COVE_PRESENTATION_PREFIX: "campaign/stage/" },
  ]) {
    assert.equal((await worker.fetch(relayRequest(), { ...customerEnv, ...bad })).status, 503);
  }
  assert.equal((await worker.fetch(relayRequest(new Headers()), customerEnv)).status, 401);
  const forgedRelay = new Headers(relayHeaders);
  forgedRelay.set("x-cove-fast-country", "US");
  assert.equal((await worker.fetch(relayRequest(forgedRelay), customerEnv)).status, 401);
  assert.equal(
    (await worker.fetch(relayRequest(relayHeaders, "/checkout"), customerEnv)).status,
    404,
  );
  const cookieRelay = new Headers(relayHeaders);
  cookieRelay.set("cookie", "fore-auth=customer-session");
  assert.equal((await worker.fetch(relayRequest(cookieRelay), customerEnv)).status, 404);
  assert.equal(
    (
      await worker.fetch(relayRequest(), {
        ...customerEnv,
        COVE_STRANGLER_RELEASE_CERTIFIED: "0",
      })
    ).status,
    503,
  );
  assert.ok(firstBootstrap.catalog.results.length > 1);
  // The real seeded, rights-checked synthetic HTML is reused for interaction
  // testing in Chromium rather than testing a disconnected hand-written page.
  fs.mkdirSync("artifacts", { recursive: true });
  const fixtureHtml = renderStranglerStorefront(firstBootstrap, "http://127.0.0.1", true);
  // Attribute-sourced navigation follows only a parsed same-origin path.
  assert.match(fixtureHtml, /function sameOriginPath\(raw\)/);
  assert.match(fixtureHtml, /url\.origin !== location\.origin/);
  assert.doesNotMatch(fixtureHtml, /location\.assign\((?:href|button\.getAttribute)/);
  fs.writeFileSync("artifacts/strangler-fixture.html", fixtureHtml);

  const phaseOrigin = "https://cove-storefront-phase-staging.cove-jibrilmohamud.workers.dev";
  const phaseRequest = new Request(phaseOrigin, {
    headers: { "x-cove-client-country": "US", "cf-connecting-ip": "203.0.113.3" },
  });
  // Synthetic D1 fixture only; the protected live workflow independently proves
  // the deployed facade, private D1 Read credential, and primary receipts.
  const phaseDb = new Proxy(env.DB, {
    get(target, key) {
      if (key === "covePrimaryOnlyReadTransport") return true;
      const value = Reflect.get(target, key, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const phaseEnv = { ...env, DB: phaseDb, COVE_CANONICAL_READONLY_FETCH: "1" };
  const phase = await maybeCanonicalPhaseFirstPaint(phaseRequest, phaseEnv, performance.now());
  assert.equal(phase.status, 200);
  assert.match(phase.headers.get("server-timing"), /cove_backend_lean;dur=0/);
  assert.match(phase.headers.get("server-timing"), /cove_ssr_local_rights;dur=0/);
  assert.match(await phase.text(), /class="book-card"/);
  assert.equal(
    await maybeCanonicalPhaseFirstPaint(
      new Request("https://www.covereads.com"),
      phaseEnv,
      performance.now(),
    ),
    null,
  );
  assert.equal(
    (
      await maybeCanonicalPhaseFirstPaint(
        phaseRequest,
        { ...phaseEnv, DB: env.DB },
        performance.now(),
      )
    ).status,
    503,
  );
  assert.equal(
    await maybeCanonicalPhaseFirstPaint(
      new Request(phaseOrigin, {
        headers: { ...Object.fromEntries(phaseRequest.headers), cookie: "fore-auth=session" },
      }),
      phaseEnv,
      performance.now(),
    ),
    null,
  );
  const first = firstBootstrap.catalog.results[0];
  await env.DB.prepare("UPDATE products SET storefront_status='inactive' WHERE id=?")
    .bind(first.productId)
    .run();
  assert.ok(
    !(await (await worker.fetch(request(), env)).text()).includes(
      'data-product="' + first.productId + '"',
    ),
  );
  const second = firstBootstrap.catalog.results[1];
  await env.DB.prepare(
    "UPDATE rights_grants SET status='revoked' WHERE edition_id=? AND decision='allow'",
  )
    .bind(second.editionId)
    .run();
  assert.ok(
    !(await (await worker.fetch(request(), env)).text()).includes(
      'data-product="' + second.productId + '"',
    ),
  );
  const phaseAfter = await maybeCanonicalPhaseFirstPaint(phaseRequest, phaseEnv, performance.now());
  assert.equal(phaseAfter.status, 200);
  const phaseAfterHtml = await phaseAfter.text();
  assert.ok(!phaseAfterHtml.includes('data-product="' + first.productId + '"'));
  assert.ok(!phaseAfterHtml.includes('data-product="' + second.productId + '"'));
  const down = await worker.fetch(request(), {
    ...env,
    DB: {
      prepare() {
        throw Error("D1 unavailable");
      },
      batch() {
        throw Error("D1 unavailable");
      },
    },
  });
  assert.equal(down.status, 503);
  assert.equal(
    (
      await worker.fetch(request(), {
        ...env,
        COVE_STOREFRONT_READ_LIMITER: {
          async limit() {
            return { success: false };
          },
        },
      })
    ).status,
    429,
  );
  const malicious = structuredClone(firstBootstrap);
  malicious.catalog.results = [
    {
      ...first,
      title: "<script>alert(1)</script>",
      formats: { "image/jpeg": "javascript:alert(1)" },
    },
  ];
  const escaped = renderStranglerStorefront(malicious, "https://cove.test");
  assert.doesNotMatch(escaped, /<script|javascript:/);
  assert.match(escaped, /&lt;script&gt;/);
  console.log(
    "PASS: clean main-base strangler; live rights shelf parity US/CA/SA/JP, revocation, stage gates, fail-closed, identity delegation, escaping.",
  );
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
