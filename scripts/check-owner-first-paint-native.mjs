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
import { validateHtml } from "./check-production-storefront-performance.mjs";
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
  const owner = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: "ts",
      contents: `
    import {CoveStorefrontReadEntrypoint} from './src/storefront-strangler/production-consolidated-owner.worker';
    export class ClosedOwner extends CoveStorefrontReadEntrypoint {
      constructor(ctx,env){super(ctx,{...env,PRIMARY_DB:{withSession(mode){
        if(mode!=='first-primary')throw Error('fixture_not_primary');
        return {prepare(sql){return {bind(...values){return {async all(){
          const response=await fetch('https://fixture.invalid/select',{method:'POST',body:JSON.stringify({sql,values})});
          if(!response.ok)throw Error('fixture_read_failed');return response.json();
        }}}}}};
      }}});}
    }
    export default {fetch(){return new Response(null,{status:404})}};`,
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
    replica = false;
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
  mf = new Miniflare(convertV4MiniflareOptions ? convertV4MiniflareOptions(config) : config);
  const client = await mf.getWorker("ssr");
  const url = "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev/";
  const headers = {
    authorization: "Bearer " + "a".repeat(64),
    "cf-connecting-ip": "192.0.2.28",
    "accept-language": "en-US,en;q=0.9",
    "x-cove-client-country": "CA",
    "cf-ipcountry": "CA",
  };
  const get = (extra = {}) => client.fetch(url, { cf: { country: "US" }, headers, ...extra });
  assert.equal((await client.fetch(url)).status, 401);
  assert.equal((await get({ method: "POST" })).status, 405);
  assert.equal(reads, 0, "Ingress denial cannot launch primary reads");
  const first = await get();
  const html = await first.text();
  assert.equal(validateHtml(first.status, first.headers.get("content-type") || "", html), 24);
  assert.match(first.headers.get("cache-control"), /no-store/);
  assert.match(first.headers.get("server-timing"), /cove_backend_owner_primary;dur=0/);
  assert.ok(reads >= 2);
  assert.equal(restCalls, 0);
  await local.DB.prepare("UPDATE rights_grants SET decision='deny'").bind().run();
  const withdrawn = await get();
  assert.equal(withdrawn.status, 200);
  assert.equal(
    ((await withdrawn.text()).match(/class=["']book-card["']/g) || []).length,
    0,
    "Next SSR sees current withdrawals rather than a cross-request shelf",
  );
  for (const failure of ["replica", "unavailable"]) {
    replica = failure === "replica";
    ownerUnavailable = failure === "unavailable";
    const denied = await get();
    assert.equal(denied.status, 503);
    assert.equal(((await denied.text()).match(/class=["']book-card["']/g) || []).length, 0);
  }
  assert.equal(restCalls, 0);
  assert.equal((await (await mf.getWorker("owner")).fetch("https://fixture.invalid/")).status, 404);
  console.log(
    "PASS: built native SSR + actual owner entrypoint RPC; 24 live-rights cards, trusted geo, withdrawal continuity, no REST fallback, auth/mutation denial and primary failure closed",
  );
} finally {
  if (mf) await mf.dispose();
  rmSync(dir, { recursive: true, force: true });
}
