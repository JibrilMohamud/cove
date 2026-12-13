import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-native-worker-d1-"));
try {
  await build({
    entryPoints: ["src/lib/cloudflare-native-bindings.server.ts"],
    bundle: true,
    platform: "neutral",
    format: "esm",
    outfile: path.join(root, "bindings.mjs"),
    logLevel: "silent",
  });
  const { resolveNativeWorkerBindings, readonlyPresentationScope } = await import(
    path.join(root, "bindings.mjs")
  );
  const d1 = { prepare: () => ({}) };
  const worker = { DB: d1, BUCKET: { name: "r2" }, COVE_SSR_STAGING_GATE_KEY: "native-only" };
  const plain = new Request("https://cove.example/", {
    headers: { "cf-ipcountry": "US", "x-cove-client-country": "US" },
  });
  let calls = 0;
  const getter = async () => {
    calls += 1;
    return worker;
  };
  const unsupported = await resolveNativeWorkerBindings(
    plain,
    { FORE_ENVIRONMENT: "production" },
    getter,
  );
  assert.equal(unsupported.DB, undefined);
  assert.equal(calls, 0, "Untrusted headers never authorize binding access");

  const trusted = new Request("https://cove.example/");
  Object.defineProperty(trusted, "cf", { value: { country: "CA" } });
  const resolved = await resolveNativeWorkerBindings(
    trusted,
    { FORE_ENVIRONMENT: "production", DB: undefined, COVE_SSR_STAGING_GATE_KEY: "old" },
    getter,
  );
  assert.equal(resolved.DB, d1);
  assert.equal(resolved.BUCKET, worker.BUCKET);
  assert.equal(resolved.COVE_SSR_STAGING_GATE_KEY, "native-only");
  assert.equal(calls, 1);
  assert.equal((await resolveNativeWorkerBindings(trusted, { DB: d1 }, getter)).DB, d1);
  assert.equal(calls, 1, "Already bound Workers must not reload environment");

  const stage = await resolveNativeWorkerBindings(plain, { COVE_SSR_STAGING: "1" }, getter);
  assert.equal(stage.DB, d1);
  assert.equal(calls, 2, "Staging may recover its own Worker bindings");

  const failClosed = await resolveNativeWorkerBindings(
    trusted,
    { FORE_ENVIRONMENT: "production" },
    async () => {
      throw new Error("Cloudflare binding unavailable");
    },
  );
  assert.equal(failClosed.DB, undefined, "Never synthesize a rights database");
  const rpc = {
    COVE_CANONICAL_READONLY_RPC: "1",
    COVE_CANONICAL_READONLY: {
      query: async () => [{ success: true, results: [{ value: 7 }], meta: {} }],
    },
  };
  const readonly = await resolveNativeWorkerBindings(trusted, {}, async () => rpc);
  assert.equal(await readonly.DB.prepare("SELECT 7 AS value").first("value"), 7);
  await assert.rejects(() => resolveNativeWorkerBindings(trusted, { ...rpc, DB: d1 }, getter));
  const unbound = await resolveNativeWorkerBindings(trusted, {}, async () => ({
    ...rpc,
    COVE_CANONICAL_READONLY: undefined,
  }));
  assert.equal(unbound.DB, undefined, "Missing read service has no native fallback");
  let privateFetchCalls = 0;
  const fetchBinding = {
    COVE_SSR_STAGING: "1",
    COVE_CANONICAL_READONLY_FETCH: "1",
    COVE_CANONICAL_READONLY: {
      async fetch(request) {
        privateFetchCalls++;
        assert.equal(request.method, "POST");
        assert.equal(new URL(request.url).pathname, "/__cove/stage/primary-read");
        const { batch } = await request.json();
        return Response.json(
          {
            result: batch.map(() => ({
              success: true,
              results: [{ value: 11 }],
              meta: { served_by_primary: true },
            })),
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  };
  const fetched = await resolveNativeWorkerBindings(trusted, {}, async () => fetchBinding);
  assert.equal(await fetched.DB.prepare("SELECT 11 AS value").first("value"), 11);
  assert.equal(privateFetchCalls, 1, "Placement experiment must invoke fetch, not query RPC");
  const mixedFetch = await resolveNativeWorkerBindings(trusted, {}, async () => ({
    ...fetchBinding,
    COVE_CANONICAL_READONLY_RPC: "1",
  }));
  assert.equal(mixedFetch.DB, undefined, "Mixed transport never authorizes D1 fallback");
  const noStageGate = await resolveNativeWorkerBindings(trusted, {}, async () => ({
    ...fetchBinding,
    COVE_SSR_STAGING: undefined,
  }));
  assert.equal(noStageGate.DB, undefined, "Production cannot opt into stage-only fetch");
  const unprovenPrimary = await resolveNativeWorkerBindings(trusted, {}, async () => ({
    ...fetchBinding,
    COVE_CANONICAL_READONLY: {
      async fetch() {
        return Response.json(
          {
            result: [
              { success: true, results: [{ value: 2 }], meta: { served_by_primary: false } },
            ],
          },
          { headers: { "cache-control": "no-store" } },
        );
      },
    },
  }));
  await assert.rejects(
    unprovenPrimary.DB.prepare("SELECT 2").first(),
    /Canonical primary read unavailable/,
  );
  const missingNoStore = await resolveNativeWorkerBindings(trusted, {}, async () => ({
    ...fetchBinding,
    COVE_CANONICAL_READONLY: {
      async fetch() {
        return Response.json({ result: [] });
      },
    },
  }));
  await assert.rejects(missingNoStore.DB.prepare("SELECT 2").first(), /Canonical read unavailable/);
  const nativeStage = new Request(
    "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev/",
  );
  let liveReads = 0;
  const stageRpc = {
    COVE_SSR_STAGING: "1",
    COVE_CANONICAL_READONLY_RPC: "1",
    COVE_CANONICAL_READONLY: {
      async query() {
        liveReads++;
        return [{ success: true, results: [{ value: liveReads }], meta: {} }];
      },
    },
  };
  const a = await resolveNativeWorkerBindings(nativeStage, stageRpc);
  const b = await resolveNativeWorkerBindings(nativeStage, stageRpc);
  assert.notEqual(a.DB, b.DB, "Never share request-owned read facades");
  assert.equal(readonlyPresentationScope(a.DB), readonlyPresentationScope(b.DB));
  assert.equal(await a.DB.prepare("SELECT 1").first("value"), 1);
  assert.equal(await b.DB.prepare("SELECT 1").first("value"), 2);
  await assert.rejects(() => b.DB.prepare("DELETE FROM products").run(), /read-only/);
  assert.equal(b.DB.covePrimaryOnlyReadTransport, true);
  await assert.rejects(
    () => b.DB.prepare("INSERT INTO api_cache(key) VALUES('test') RETURNING key").first(),
    /read-only/,
  );
  await assert.rejects(
    () => b.DB.batch([b.DB.prepare("SELECT 1"), b.DB.prepare("DELETE FROM api_cache")]),
    /read-only/,
  );
  assert.equal(liveReads, 2, "Failed mutation and mixed batch never reach the REST service");
  const other = await resolveNativeWorkerBindings(plain, stageRpc);
  assert.equal(readonlyPresentationScope(other.DB), other.DB);
  assert.notEqual(readonlyPresentationScope(other.DB), readonlyPresentationScope(a.DB));
  const nonStage = await resolveNativeWorkerBindings(nativeStage, {
    ...stageRpc,
    COVE_SSR_STAGING: "0",
  });
  assert.equal(readonlyPresentationScope(nonStage.DB), nonStage.DB);
  assert.equal(readonlyPresentationScope(fetched.DB), fetched.DB);
  const phaseStage = new Request(
    "https://cove-storefront-phase-staging.cove-jibrilmohamud.workers.dev/",
  );
  const phaseA = await resolveNativeWorkerBindings(phaseStage, fetchBinding);
  const phaseB = await resolveNativeWorkerBindings(phaseStage, fetchBinding);
  assert.notEqual(phaseA.DB, phaseB.DB, "Fetch transport retains request-owned D1 facades");
  assert.equal(readonlyPresentationScope(phaseA.DB), readonlyPresentationScope(phaseB.DB));
  assert.notEqual(readonlyPresentationScope(phaseA.DB), readonlyPresentationScope(a.DB));
  assert.notEqual(readonlyPresentationScope(phaseA.DB), phaseA.DB);
  const beforeReads = privateFetchCalls;
  await phaseA.DB.prepare("SELECT 11").all();
  await phaseB.DB.prepare("SELECT 11").all();
  assert.equal(privateFetchCalls, beforeReads + 2, "Public display scope never caches live SQL");
  await assert.rejects(() => phaseA.DB.prepare("DELETE FROM products").run(), /read-only/);
  console.log("Cloudflare-native D1 binding handoff and legal country isolation: PASS");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
