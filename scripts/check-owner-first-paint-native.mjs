// Local workerd correctness proof, not hosted latency or production evidence.
// Only the native D1 receipt is substituted: local D1 omits remote primary
// metadata. Actual SSR, RPC entrypoint, rights SQL, DTOs and auth gates run.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdtempSync, cpSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createRequire } from "node:module";
import { localBindings } from "./local-api.mjs";
import { validateHtml, nativeFirstPaintProof } from "./check-production-storefront-performance.mjs";
import "./release/build-owner-first-paint.mjs";
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = require(
  process.env.COVE_MINIFLARE_MODULE || "miniflare",
);
const dir = mkdtempSync(join(tmpdir(), "cove-first-paint-native-"));
let mf;
try {
  cpSync("drizzle", join(dir, "drizzle"), { recursive: true });
  const local = localBindings(dir);
  const seed = JSON.parse(readFileSync("src/features/fore/catalog-seed.json", "utf8")).results[0];
  local.seedAdditionalLocalCatalogBooks(
    Array.from({ length: 30 }, (_, i) => ({
      ...seed,
      id: 100001 + i,
      title: `Closed native fixture ${i}`,
      copyright: false,
    })),
  );
  const fixtureSource = `
    import {CoveStorefrontReadEntrypoint} from './src/storefront-strangler/production-consolidated-owner.worker';
    export class ClosedOwner extends CoveStorefrontReadEntrypoint {
      constructor(ctx,env){super(ctx,{...env,PRIMARY_DB:{withSession(mode){
        if(mode!=='first-primary')throw Error('fixture_not_primary');
        return {async batch(statements){return Promise.all(statements.map(s=>s.all()));},prepare(sql){return {bind(...values){return {async all(){
          const response=await fetch('https://fixture.invalid/select',{method:'POST',body:JSON.stringify({sql,values})});
          if(!response.ok)throw Error('fixture_read_failed');return response.json();
        }}}}}};
      }}});}
    }
    export default {fetch(){return new Response(null,{status:404})}};`;
  const owner = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents: fixtureSource,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    write: false,
    logLevel: "silent",
    external: ["node:*", "cloudflare:*"],
    alias: { jszip: "jszip/dist/jszip.min.js" },
    conditions: ["workerd", "worker", "browser", "import", "default"],
    mainFields: ["browser", "module", "main"],
  });
  let reads = 0,
    restCalls = 0,
    ownerUnavailable = false,
    replica = false,
    holdNextRead = false,
    releaseRead,
    readStarted;
  const config = {
    workers: [
      {
        name: "owner",
        modules: true,
        script: owner.outputFiles[0].text,
        compatibilityDate: "2026-10-17",
        compatibilityFlags: ["nodejs_compat"],
        bindings: {
          FORE_ENVIRONMENT: "production",
          COVE_PRODUCTION_STOREFRONT_READ_ENABLED: "1",
          COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT: "fetch-v2",
          COVE_RIGHTS_OWNER_PRIMARY_ID: "4bd657ac-8789-403e-a28c-93aba8d0a989",
        },
        ratelimits: {
          COVE_STOREFRONT_READ_LIMITER: {
            namespace_id: "991731904",
            simple: { limit: 180, period: 60 },
          },
        },
        outboundService: async (request) => {
          assert.equal(request.url, "https://fixture.invalid/select");
          if (ownerUnavailable) return new Response(null, { status: 503 });
          if (holdNextRead) {
            holdNextRead = false;
            await new Promise((resolve) => {
              releaseRead = resolve;
              readStarted?.();
            });
          }
          const { sql, values } = await request.json();
          assert.match(sql, /^\s*(SELECT|WITH)\b/i);
          reads++;
          const rows = await local.DB.prepare(sql)
            .bind(...values)
            .all();
          return Response.json({
            ...rows,
            success: true,
            meta: { served_by_primary: !replica, changes: 0 },
          });
        },
      },
      {
        name: "readonly",
        modules: true,
        script: `import {WorkerEntrypoint} from 'cloudflare:workers';
        export default class extends WorkerEntrypoint {async query(){await fetch('https://rest.invalid/query');throw Error('unexpected REST fallback')}fetch(){return new Response(null,{status:404})}}`,
        outboundService: () => {
          restCalls++;
          return new Response(null, { status: 503 });
        },
      },
      {
        name: "ssr",
        rootPath: resolve(".output/server"),
        modules: readdirSync(".output/server", { recursive: true })
          .filter((p) => p.endsWith(".mjs"))
          .sort((a, b) => (b === "index.mjs") - (a === "index.mjs"))
          .map((p) => ({
            type: "ESModule",
            path: p,
            contents: readFileSync(join(".output/server", p), "utf8"),
          })),
        compatibilityDate: "2026-10-17",
        compatibilityFlags: ["nodejs_compat"],
        bindings: {
          COVE_CANONICAL_READONLY_RPC: "1",
          COVE_OWNER_FIRST_PAINT_RPC: "1",
          COVE_SSR_STAGING: "1",
          COVE_SSR_STAGING_GATE_KEY: "a".repeat(64),
          COVE_OPS_TELEMETRY_MODE: "analytics-engine",
          FORE_ENVIRONMENT: "production",
          FORE_DEFAULT_TERRITORY: "US",
          FORE_PUBLIC_URL: "https://cove-puce-theta.vercel.app",
        },
        serviceBindings: {
          COVE_CANONICAL_READONLY: "readonly",
          COVE_FIRST_PAINT_OWNER: { name: "owner", entrypoint: "ClosedOwner" },
        },
        ratelimits: {
          COVE_STOREFRONT_READ_LIMITER: {
            namespace_id: "731903",
            simple: { limit: 180, period: 60 },
          },
        },
        outboundService: () => new Response(null, { status: 401 }),
      },
    ],
  };
  const full = config.workers.find((w) => w.name === "ssr");
  config.workers.push({
    ...full,
    name: "ssr-fetch",
    bindings: { ...full.bindings, COVE_OWNER_FIRST_PAINT_TRANSPORT: "fetch" },
  });
  config.workers.push({
    ...full,
    name: "ssr-thin",
    bindings: {
      ...full.bindings,
      COVE_OWNER_FIRST_PAINT_TRANSPORT: "fetch",
      COVE_NATIVE_THIN_FIRST_PAINT: "1",
    },
  });
  const exactOwner = config.workers.find((w) => w.name === "owner");
  config.workers.push({
    ...exactOwner,
    name: "owner-built",
    script: undefined,
    modules: [
      {
        type: "ESModule",
        path: "fixture.mjs",
        contents: fixtureSource.replace(
          "./src/storefront-strangler/production-consolidated-owner.worker",
          "./read.mjs",
        ),
      },
      ...["read.mjs", "__cove_first_paint_ui_catalog.mjs"].map((name) => ({
        type: "ESModule",
        path: name,
        contents: readFileSync(join(".output/owner-first-paint", name), "utf8"),
      })),
    ],
  });
  config.workers.push({
    name: "owner-built-client",
    modules: true,
    compatibilityDate: "2026-10-17",
    script: `export default {fetch(request,env){return env.OWNER.fetch(request)}}`,
    serviceBindings: { OWNER: { name: "owner-built", entrypoint: "ClosedOwner" } },
  });
  config.workers.push({
    ...full,
    name: "ssr-direct",
    serviceBindings: {
      ...full.serviceBindings,
      COVE_FIRST_PAINT_OWNER: { name: "owner-built", entrypoint: "ClosedOwner" },
    },
    modules: [...full.modules].sort(
      (a, b) => (b.path === "native-stage-ingress.mjs") - (a.path === "native-stage-ingress.mjs"),
    ),
    bindings: {
      ...full.bindings,
      COVE_OWNER_FIRST_PAINT_TRANSPORT: "fetch",
      COVE_NATIVE_THIN_FIRST_PAINT: "1",
    },
  });
  const directConfig = config.workers.find((w) => w.name === "ssr-direct");
  config.workers.push({
    ...directConfig,
    name: "ssr-edge",
    bindings: { ...directConfig.bindings, COVE_EDGE_FIRST_PAINT: "1" },
  });
  mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
  const url = "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev/";
  const gets = [];
  for (const [index, name] of [
    "ssr",
    "ssr-fetch",
    "ssr-thin",
    "ssr-direct",
    "ssr-edge",
  ].entries()) {
    const client = await mf.getWorker(name);
    const headers = {
      authorization: "Bearer " + "a".repeat(64),
      "cf-connecting-ip": `192.0.2.${28 + index}`,
      "accept-language": "en-US,en;q=0.9",
      "x-cove-client-country": "CA",
      "cf-ipcountry": "CA",
    };
    const get = (extra = {}) => client.fetch(url, { cf: { country: "US" }, headers, ...extra });
    gets.push(get);
    const before = reads;
    assert.equal((await client.fetch(url)).status, 401);
    assert.equal((await get({ method: "POST" })).status, 405);
    assert.equal(reads, before);
    for (const concurrency of name === "ssr" ? [1] : [1, 4, 8, 16]) {
      const rows = await Promise.all(
        Array.from({ length: concurrency }, async () => {
          const response = await get();
          const html = await response.text();
          assert.equal(
            validateHtml(response.status, response.headers.get("content-type") || "", html),
            24,
          );
          assert.match(response.headers.get("cache-control"), /no-store/);
          assert.match(response.headers.get("server-timing"), /cove_backend_owner_primary;dur=0/);
          if (name === "ssr-thin" || name === "ssr-direct" || name === "ssr-edge") {
            assert.match(response.headers.get("server-timing"), /cove_native_thin;dur=0/);
            assert.doesNotMatch(html, /__TSR|tsr-stream|react-refresh/);
            assert.match(html, /id="thin-search"/);
            if (name === "ssr-direct" || name === "ssr-edge")
              assert.ok(nativeFirstPaintProof(response.headers));
            if (name === "ssr-edge") {
              assert.match(
                response.headers.get("server-timing"),
                /cove_edge_current_receipt;dur=0/,
              );
              assert.match(
                response.headers.get("server-timing"),
                /cove_edge_presentation_(hit|miss);dur=0/,
              );
            }
          }
        }),
      );
      assert.equal(rows.length, concurrency);
    }
  }
  // The deployed artifacts must retain the original framework and JSON locale response.
  const direct = await mf.getWorker("ssr-direct");
  const security = await direct.fetch(new URL("/.well-known/security.txt", url), {
    cf: { country: "US" },
    headers: { authorization: "Bearer " + "a".repeat(64) },
  });
  assert.equal(security.status, 200);
  assert.match(await security.text(), /^Contact:/m);
  assert.match(security.headers.get("cache-control"), /no-store/);
  assert.equal((await direct.fetch(new URL("/assets/missing.js", url))).status, 401);
  const exactClient = await mf.getWorker("owner-built-client");
  const jsonReply = await exactClient.fetch("https://owner.internal/first-paint", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      nonce: "b".repeat(32),
      country: "US",
      language: "es-ES,es;q=0.9",
      ip: "192.0.2.55",
    }),
  });
  assert.equal(jsonReply.status, 200);
  const json = JSON.parse((await jsonReply.json()).body);
  assert.ok(Object.keys(json.context.uiMessages).length > 0);
  // One request's unresolved I/O may not become another request's promise.
  const get = gets[3];
  holdNextRead = true;
  const started = new Promise((resolve) => {
    readStarted = resolve;
  });
  const controller = new AbortController();
  const abandoned = get({ signal: controller.signal }).catch(() => null);
  await started;
  const independent = await get();
  assert.equal(
    validateHtml(
      independent.status,
      independent.headers.get("content-type") || "",
      await independent.text(),
    ),
    24,
  );
  controller.abort();
  releaseRead();
  await abandoned;
  assert.equal((await get()).status, 200, "Canceled caller cannot poison later visitors");
  const edgeGet = gets[4];
  const edgeWarm = await edgeGet();
  assert.equal(edgeWarm.status, 200);
  assert.match(edgeWarm.headers.get("server-timing"), /cove_edge_presentation_hit;dur=0/);
  await edgeWarm.text();
  ownerUnavailable = true;
  const failedEdge = await edgeGet();
  assert.equal(failedEdge.status, 503);
  assert.doesNotMatch(await failedEdge.text(), /class=["']book-card["']/);
  ownerUnavailable = true;
  assert.equal((await get()).status, 503);
  ownerUnavailable = false;
  assert.equal((await get()).status, 200, "Transient failure is not retained as a shared promise");
  await local.DB.prepare("UPDATE rights_grants SET decision='deny'").bind().run();
  for (const fetch of gets) {
    const withdrawn = await fetch();
    assert.equal(withdrawn.status, 200);
    assert.equal(((await withdrawn.text()).match(/class=["']book-card["']/g) || []).length, 0);
  }
  for (const failure of ["replica", "unavailable"]) {
    replica = failure === "replica";
    ownerUnavailable = failure === "unavailable";
    for (const fetch of gets) {
      const denied = await fetch();
      assert.equal(denied.status, 503);
      assert.equal(((await denied.text()).match(/class=["']book-card["']/g) || []).length, 0);
    }
  }
  assert.equal(restCalls, 0);
  assert.equal((await (await mf.getWorker("owner")).fetch("https://fixture.invalid/")).status, 404);
  console.log(
    "PASS: built framework and thin native SSR + actual owner RPC/private fetch; overlap, cancellation and 1/4/8/16; 24 live-rights cards, trusted geo, withdrawal continuity, no REST fallback, auth/mutation denial and primary failure closed",
  );
} finally {
  if (mf) await mf.dispose();
  rmSync(dir, { recursive: true, force: true });
}
