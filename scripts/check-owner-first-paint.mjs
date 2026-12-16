import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, cpSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { localBindings } from "./local-api.mjs";

const dir = mkdtempSync(join(tmpdir(), "cove-owner-first-paint-"));
try {
  cpSync("drizzle", join(dir, "drizzle"), { recursive: true });
  await build({
    stdin: {
      contents: `export * from './src/storefront-strangler/owner-first-paint';
    export * from './src/lib/owner-first-paint-client';
    export * from './src/storefront-strangler/owner-first-paint-html';
    export * from './src/storefront-strangler/owner-first-paint-presentation';
    export * from './src/lib/edge-first-paint';
    export * from './src/storefront-strangler/d1-resource-receipt';
    export {resolveStorefrontContext} from './src/features/fore/localization.server';
    export {serveLeanAnonymousBootstrap} from './src/features/fore/storefront-anonymous-bootstrap.server';`,
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(dir, "intent.mjs"),
    logLevel: "silent",
  });
  const p = await import(pathToFileURL(join(dir, "intent.mjs")));
  const local = localBindings(dir);
  const input = {
    nonce: "a".repeat(32),
    country: "US",
    language: "en-US,en;q=0.9",
    ip: "192.0.2.28",
  };
  let allow = true,
    primary = true,
    sessions = 0,
    reads = 0,
    batchMode = "valid";
  const db = {
    withSession(mode) {
      assert.equal(mode, "first-primary");
      sessions++;
      return {
        async batch(statements) {
          const rows = await Promise.all(statements.map((s) => s.all()));
          if (batchMode === "partial") return rows.slice(0, 1);
          if (batchMode === "mixed-primary") rows.at(-1).meta.served_by_primary = false;
          return rows;
        },
        prepare(sql) {
          assert.match(sql, /^\s*(SELECT|WITH)\b/i);
          reads++;
          return {
            bind(...values) {
              return {
                async all() {
                  const value = await local.DB.prepare(sql)
                    .bind(...values)
                    .all();
                  return {
                    ...value,
                    success: true,
                    meta: { served_by_primary: primary, changes: 0 },
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  const env = {
    PRIMARY_DB: db,
    COVE_RIGHTS_OWNER_PRIMARY_ID: p.OWNER_FIRST_PAINT_PRIMARY,
    COVE_PRODUCTION_STOREFRONT_READ_ENABLED: "1",
    FORE_ENVIRONMENT: "production",
    COVE_STOREFRONT_READ_LIMITER: { limit: async () => ({ success: allow }) },
  };
  const call = async (value = input) => JSON.parse((await p.readOwnerFirstPaint(env, value)).body);
  const first = await call();
  assert.ok(first.catalog.results.length > 1);
  assert.equal(first.context.rightsCountry, "US");
  assert.equal(first.context.currency, "USD");
  assert.equal(sessions, 1, "Two initial reads share one request-owned native batch");
  assert.equal(reads, 2);
  for (const [mode, reason] of [
    ["partial", /batch_incomplete/],
    ["mixed-primary", /primary_unverified/],
  ]) {
    batchMode = mode;
    await assert.rejects(call, reason);
  }
  batchMode = "valid";
  const solo = await p.ownerFirstPaintReadDb(db).prepare("SELECT 1 AS value").all();
  assert.equal(solo.results[0].value, 1, "A lone queued statement flushes without hanging");
  // A slow primary gets exactly one attempt, even beyond the old hedge delay.
  let releaseSlow,
    attempts = 0;
  const slowPrimary = {
    withSession(constraint) {
      assert.equal(constraint, "first-primary");
      attempts++;
      const native = db.withSession(constraint);
      return {
        ...native,
        async batch(statements) {
          await new Promise((resolve) => {
            releaseSlow = resolve;
          });
          return native.batch(statements);
        },
      };
    },
  };
  const measured = { calls: 0, statements: 0, bindingMs: 0, sqlMs: 0 };
  const single = p.ownerFirstPaintReadDb(slowPrimary, measured);
  const delayed = single.batch([single.prepare("SELECT 1 AS value")]);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(attempts, 1);
  releaseSlow();
  assert.equal((await delayed)[0].results[0].value, 1);
  assert.equal(measured.calls, 1);
  // Resource receipts retain method semantics, never include values or error text.
  const events = [];
  const previousInfo = console.info;
  let originalFirstCalls = 0,
    originalAllCalls = 0,
    originalBatches = 0;
  const native = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        async first() {
          originalFirstCalls++;
          return { secret: "private-result" };
        },
        async all() {
          originalAllCalls++;
          return {
            success: true,
            results: [],
            meta: {
              served_by_primary: true,
              rows_read: 17,
              rows_written: 0,
              timings: { sql_duration_ms: 2.5 },
            },
          };
        },
        async run() {
          throw Error(
            "D1 DB is overloaded. Too many resources consumed within a 10 second window. private-error",
          );
        },
      };
    },
    async batch(statements) {
      originalBatches++;
      return Promise.all(statements.map((x) => x.all()));
    },
  };
  console.info = (message) => events.push(JSON.parse(message));
  try {
    const observed = p.observedD1(native, { binding: "PRIMARY_DB", workload: "scheduled:fixture" });
    const stmt = observed.prepare("SELECT 1 WHERE ? IS NOT NULL").bind("private-parameter");
    assert.deepEqual(await stmt.first(), { secret: "private-result" });
    assert.equal(originalAllCalls, 0);
    await observed.batch([stmt]);
    await assert.rejects(stmt.run(), /private-error/);
    assert.equal(originalFirstCalls, 1);
    assert.equal(originalBatches, 1);
    assert.equal(events[0].statements[0].rowsRead, null);
    assert.equal(events[1].statements[0].rowsRead, 17);
    assert.equal(events[1].statements[0].sqlMs, 2.5);
    assert.equal(events[2].outcome, "d1-resource-window");
    assert.match(events[0].statements[0].fingerprint, /^[a-f0-9]{64}$/);
    assert.equal(events[0].statements[0].fingerprint, events[2].statements[0].fingerprint);
    assert.doesNotMatch(
      JSON.stringify(events),
      /private-parameter|private-result|private-error|SELECT 1/,
    );
    assert.throws(() => observed.batch([native.prepare("SELECT 1")]), /foreign_statement/);
  } finally {
    console.info = previousInfo;
  }
  const product = first.catalog.results[0];
  await local.DB.prepare("UPDATE rights_grants SET decision='deny' WHERE edition_id=?")
    .bind(product.editionId)
    .run();
  const withdrawn = await call();
  assert.ok(
    !withdrawn.catalog.results.some((b) => b.productId === product.productId),
    "Every call sees current primary withdrawal",
  );
  const request = new Request("https://stage.invalid/api/fore/storefront/bootstrap", {
    headers: {
      "x-cove-client-country": "US",
      "cf-connecting-ip": input.ip,
      "accept-language": input.language,
    },
  });
  const response = await p.ownerFirstPaintResponse(request, {
    bootstrap: (x) => p.readOwnerFirstPaint(env, x),
  });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("server-timing"), /cove_owner_primary;dur=0/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  for (const change of [
    { sql: "SELECT * FROM users" },
    { country: "us" },
    { nonce: "x" },
    { ip: "x\r\nHeader: value" },
    { language: "x".repeat(513) },
  ]) {
    const before = reads;
    await assert.rejects(() => p.readOwnerFirstPaint(env, { ...input, ...change }));
    assert.equal(reads, before);
  }
  const facade = p.ownerFirstPaintReadDb(db);
  for (const cookie of ["cove-theme=dark", "fore-locale=es-ES", "fore-currency=USD"]) {
    const context = await p.resolveStorefrontContext(
      p.ownerFirstPaintReadDb(db),
      new Request(request, { headers: { ...Object.fromEntries(request.headers), cookie } }),
      null,
      "US",
      true,
    );
    assert.equal(context.rightsCountry, "US", "Cookie localization retains network rights");
    assert.equal(context.currency, "USD");
    assert.ok(context.paymentMethods.length > 0);
  }
  await assert.rejects(() => facade.batch([local.DB.prepare("SELECT 1")]), /foreign_statement/);
  await assert.rejects(() => facade.batch([{}]), /foreign_statement/);
  const anotherRequest = p.ownerFirstPaintReadDb(db);
  await assert.rejects(
    () => facade.batch([anotherRequest.prepare("SELECT 1")]),
    /foreign_statement/,
  );
  for (const sql of [
    "DELETE FROM products",
    "SELECT 1; DELETE FROM products",
    "WITH x AS (DELETE FROM products RETURNING id) SELECT * FROM x",
    "PRAGMA query_only=off",
    "SELECT load_extension('x')",
  ])
    assert.throws(() => facade.prepare(sql));
  await assert.rejects(() => facade.prepare("SELECT 1").run());
  await assert.rejects(() => facade.batch([]));
  primary = false;
  await assert.rejects(call, /primary_unverified/);
  primary = true;
  allow = false;
  const before = reads;
  await assert.rejects(call);
  assert.equal(reads, before, "Rate limit precedes native primary reads");
  allow = true;
  for (const change of [
    { COVE_PRODUCTION_STOREFRONT_READ_ENABLED: "0" },
    { FORE_ENVIRONMENT: "staging" },
    { COVE_RIGHTS_OWNER_PRIMARY_ID: "other" },
    { PRIMARY_DB: {} },
    { COVE_STOREFRONT_READ_LIMITER: undefined },
  ])
    await assert.rejects(() => p.readOwnerFirstPaint({ ...env, ...change }, input));
  for (const change of [
    { nonce: "b".repeat(32) },
    { country: "CA" },
    { primaryId: "other" },
    { schema: "other" },
    { body: "x".repeat(1_048_577) },
  ]) {
    await assert.rejects(
      () =>
        p.ownerFirstPaintResponse(request, {
          async bootstrap(x) {
            return { ...(await p.readOwnerFirstPaint(env, x)), ...change };
          },
        }),
      /receipt_denied/,
    );
  }
  const htmlPort = {
    async fetch(r) {
      assert.equal(new URL(r.url).pathname, "/first-paint/html");
      const reply = await p.readOwnerFirstPaint(env, await r.json());
      return p.ownerFirstPaintHtml(reply, performance.now());
    },
  };
  const htmlReply = await p.ownerFirstPaintHtmlResponse(request, htmlPort);
  assert.equal(htmlReply.response.bodyUsed, false, "Caller forwards the request-owned stream");
  assert.match(await htmlReply.response.text(), /book-card/);
  for (const [header, value] of [
    ["x-cove-owner-schema", "other"],
    ["x-cove-owner-nonce", "b".repeat(32)],
    ["x-cove-owner-country", "CA"],
    ["x-cove-owner-primary", "other"],
    ["content-length", "1048577"],
    ["content-length", "0"],
    ["content-type", "application/json"],
    ["cache-control", "public"],
  ]) {
    await assert.rejects(
      () =>
        p.ownerFirstPaintHtmlResponse(request, {
          async fetch(r) {
            const good = await htmlPort.fetch(r);
            good.headers.set(header, value);
            return good;
          },
        }),
      /receipt_denied/,
    );
  }
  await assert.rejects(
    () =>
      p.ownerFirstPaintHtmlResponse(request, {
        async fetch() {
          return Response.json(
            { schema: "cove.owner-first-paint-error.v1", failure: "rate-limited" },
            { status: 429 },
          );
        },
      }),
    /owner_first_paint:rate-limited/,
  );
  // The full real renderer runs at the frontend on a miss. No prior
  // authorization survives a failed, denied, cross-country or replayed receipt.
  let presentationCalls = 0;
  let presentationMode = "live";
  let lastReceipt;
  const scoped = new Request("https://www.covereads.com/", {
    headers: {
      "x-cove-client-country": "US",
      "cf-connecting-ip": "192.0.2.28",
      "accept-language": "en-US,en;q=0.9",
    },
  });
  const edgeEnv = {
    COVE_EDGE_FIRST_PAINT: "1",
    COVE_OWNER_FIRST_PAINT_RPC: "1",
    COVE_OWNER_FIRST_PAINT_TRANSPORT: "fetch",
    COVE_NATIVE_THIN_FIRST_PAINT: "1",
    COVE_STOREFRONT_READ_LIMITER: { limit: async () => ({ success: true }) },
    COVE_FIRST_PAINT_OWNER: {
      async fetch(req) {
        presentationCalls++;
        assert.equal(req.url, "https://owner.internal/first-paint/presentation");
        const raw = await req.json();
        if (presentationMode === "denied") return new Response(null, { status: 403 });
        if (presentationMode === "replay")
          return Response.json(lastReceipt, { headers: { "cache-control": "no-store" } });
        const result = await p.ownerFirstPaintPresentation(env, raw, performance.now());
        lastReceipt = await result.response.clone().json();
        return result.response;
      },
    },
  };
  const edgeFirst = await p.maybeEdgeFirstPaint(scoped, edgeEnv);
  assert.equal(edgeFirst.status, 200);
  assert.match(edgeFirst.headers.get("server-timing"), /cove_edge_presentation_miss/);
  const edgeHtml = await edgeFirst.text();
  const originalHtml = await (
    await p.ownerFirstPaintHtml(await p.readOwnerFirstPaint(env, input, false), performance.now())
  ).text();
  assert.equal(
    edgeHtml,
    originalHtml,
    "Full storefront bytes and controls match the live renderer",
  );
  const edgeSecond = await p.maybeEdgeFirstPaint(scoped, edgeEnv);
  assert.equal(edgeSecond.status, 200);
  assert.match(edgeSecond.headers.get("server-timing"), /cove_edge_presentation_hit/);
  assert.equal(await edgeSecond.text(), edgeHtml);
  assert.equal(lastReceipt.body, null);
  assert.equal(presentationCalls, 2, "Each hit obtains fresh authority; no cached allow");
  const current = await call();
  const revoked = current.catalog.results[0];
  await local.DB.prepare("UPDATE rights_grants SET decision='deny' WHERE edition_id=?")
    .bind(revoked.editionId)
    .run();
  const afterWithdrawal = await p.maybeEdgeFirstPaint(scoped, edgeEnv);
  assert.equal(afterWithdrawal.status, 200);
  assert.match(afterWithdrawal.headers.get("server-timing"), /cove_edge_presentation_miss/);
  assert.ok(!(await afterWithdrawal.text()).includes('data-product="' + revoked.productId + '"'));

  presentationMode = "replay";
  assert.equal((await p.maybeEdgeFirstPaint(scoped, edgeEnv)).status, 503);
  presentationMode = "denied";
  assert.equal((await p.maybeEdgeFirstPaint(scoped, edgeEnv)).status, 503);
  assert.equal(presentationCalls, 5);
  presentationMode = "live";
  allow = false;
  assert.equal((await p.maybeEdgeFirstPaint(scoped, edgeEnv)).status, 503);
  allow = true;
  assert.equal(
    await p.maybeEdgeFirstPaint(
      new Request(scoped, {
        headers: { ...Object.fromEntries(scoped.headers), cookie: "fore-auth=fixture" },
      }),
      edgeEnv,
    ),
    null,
  );
  assert.equal(presentationCalls, 6);
  const different = new Request(scoped, {
    headers: { ...Object.fromEntries(scoped.headers), "accept-language": "en-US" },
  });
  assert.match(
    (await p.maybeEdgeFirstPaint(different, edgeEnv)).headers.get("server-timing"),
    /cove_edge_presentation_miss/,
  );
  let ownerCalls = 0;
  const clientEnv = {
    ...local,
    COVE_SSR_STAGING: "1",
    COVE_OWNER_FIRST_PAINT_RPC: "1",
    COVE_FIRST_PAINT_OWNER: {
      bootstrap: async () => {
        ownerCalls++;
        throw Error("owner unavailable");
      },
    },
    COVE_STOREFRONT_READ_LIMITER: { limit: async () => ({ success: false }) },
  };
  await assert.rejects(() => p.serveLeanAnonymousBootstrap(request, clientEnv));
  assert.equal(ownerCalls, 0);
  clientEnv.COVE_STOREFRONT_READ_LIMITER = { limit: async () => ({ success: true }) };
  await assert.rejects(
    () => p.serveLeanAnonymousBootstrap(request, clientEnv),
    /owner unavailable/,
  );
  assert.equal(ownerCalls, 1, "No REST/SQL fallback hides owner failure");
  console.log(
    "PASS: typed first-paint intent, exact primary sessions, current withdrawal, two-sided admission, no SQL/handle escape or fallback",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
