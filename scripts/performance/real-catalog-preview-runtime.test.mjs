import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { localBindings } from "../local-api.mjs";
import { detachedCatalog } from "../staging/catalog-isolation-profile.mjs";
import { createIsolatedPresentationReader } from "../staging/isolated-presentation-read.mjs";
import { realCatalogPreviewConfig } from "./real-catalog-preview-config.mjs";

// Runs the exact runtime branch the protected preview deploys: the generated
// Worker vars for the detached snapshot, the v2 R2/KV presentation seeded by
// the same producer and read-only adapter, and the same validity conditions
// as the hosted cold probe. A runtime gate pinned to a different snapshot,
// or a renderer regression, fails here instead of as an opaque hosted 503.
test("hosted real-catalog preview config renders a valid cold storefront", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-real-preview-runtime-"));
  try {
    fs.cpSync("drizzle", path.join(root, "drizzle"), { recursive: true });
    await build({
      entryPoints: {
        worker: "src/storefront-strangler/worker.ts",
        presentation: "src/storefront-strangler/homepage-presentation.server.ts",
        api: "src/features/fore/api.server.ts",
      },
      bundle: true,
      platform: "node",
      format: "esm",
      outdir: root,
      logLevel: "silent",
    });
    const [{ default: worker }, { produceHomepagePresentation }, { handleCoveApi }] =
      await Promise.all(
        ["worker", "presentation", "api"].map((name) => import(path.join(root, name + ".js"))),
      );
    const runId = "1234567890";
    const sha = "a".repeat(40);
    const name = `cove-strangler-real-preview-${runId}-1`;
    const origin = `https://${name}.${detachedCatalog.subdomain}.workers.dev`;
    const config = realCatalogPreviewConfig(
      JSON.parse(fs.readFileSync("wrangler.storefront-strangler.stage.jsonc", "utf8")),
      {
        account: detachedCatalog.account,
        dbId: detachedCatalog.snapshot,
        dbName: detachedCatalog.snapshotName,
        name,
        origin,
        v2: true,
        runId,
        sha,
        namespace: detachedCatalog.namespace,
      },
    );
    assert.deepEqual(config.services, []);
    const native = localBindings(root);
    const seeded = await handleCoveApi(
      new Request("https://local/api/fore/storefront/bootstrap", {
        headers: { "cf-ipcountry": "US" },
      }),
      { ...native, FORE_ENVIRONMENT: "development" },
    );
    assert.equal(seeded.status, 200);
    // Same storage layout as stage-presentation-storage.worker.mjs.
    const r2 = new Map();
    const kv = new Map();
    const prefix = config.vars.COVE_PRESENTATION_PREFIX;
    const preparation = createIsolatedPresentationReader({
      readToken: "offline-fixture-token-000000000000",
      source: detachedCatalog.snapshot,
      sourceName: detachedCatalog.snapshotName,
      fetchImpl: async (_url, init) => {
        const { sql, params } = JSON.parse(init.body);
        const rows = await native.DB.prepare(sql)
          .bind(...params)
          .all();
        return Response.json({
          success: true,
          result: [
            { ...rows, success: true, meta: { changed_db: false, changes: 0, rows_written: 0 } },
          ],
        });
      },
      onDiagnostic: () => {},
    });
    await produceHomepagePresentation(preparation, "US", {
      async get() {
        throw Error("Producer must not read a serving snapshot");
      },
      async put(key, body) {
        assert.equal(key, "private/presentation/v2/home/US.json");
        r2.set(prefix + key, body);
        kv.set(prefix + key, body);
      },
    });
    assert.equal(r2.size, 1);
    const gate = "c".repeat(64);
    const writes = [];
    const env = {
      ...config.vars,
      COVE_SSR_STAGING_GATE_KEY: gate,
      DB: new Proxy(native.DB, {
        get(target, property) {
          if (property === "exec" || property === "batch") writes.push(property);
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
      }),
      PRESENTATION: {
        async get(key) {
          const body = r2.get(key);
          return body
            ? {
                size: Buffer.byteLength(body),
                text: async () => body,
                arrayBuffer: async () => new TextEncoder().encode(body).buffer,
              }
            : null;
        },
      },
      PRESENTATION_KV: {
        async get(key) {
          return kv.get(key) ?? null;
        },
      },
      COVE_STOREFRONT_READ_LIMITER: {
        async limit() {
          return { success: true };
        },
      },
    };
    // Cloudflare's edge always supplies cf-connecting-ip and request.cf.
    const probe = (headers = {}) => {
      const request = new Request(origin + "/", {
        headers: { "cf-connecting-ip": "203.0.113.7", ...headers },
      });
      Object.defineProperty(request, "cf", { value: { country: "US", colo: "LAX" } });
      return request;
    };
    const response = await worker.fetch(probe({ authorization: "Bearer " + gate }), env);
    const html = await response.text();
    assert.equal(
      response.status,
      200,
      "Preview returned " +
        response.status +
        " " +
        JSON.stringify({
          failure: response.headers.get("x-cove-stage-failure"),
          subphase: response.headers.get("x-cove-stage-failure-subphase"),
          kind: response.headers.get("x-cove-stage-failure-kind"),
          timing: response.headers.get("server-timing"),
          body: html.slice(0, 120),
        }),
    );
    // Identical validity conditions to strangler-real-catalog-acceptance sample().
    const observedCountry = /data-rights-country="([A-Z]{2})"/.exec(html)?.[1] || null;
    assert.equal(observedCountry, "US");
    assert.ok(html.includes('id="thin-discovery-form"'));
    assert.ok(html.includes('id="thin-merchandising"'));
    assert.match(html, /class="book-card"/);
    assert.equal(response.headers.get("x-cove-renderer"), "strangler-evaluation");
    assert.match(response.headers.get("server-timing") || "", /cove_handler;dur=/);
    assert.deepEqual(writes, [], "Preview serving must not write or batch-write the snapshot");
    // The hosted run also requires the bearer gate on the same origin.
    assert.equal((await worker.fetch(probe(), env)).status, 401);
    // The geo ingress probe remains available to the hosted proof.
    const geo = new Request(origin + "/__cove_geo_probe");
    Object.defineProperty(geo, "cf", { value: { country: "US", colo: "LAX" } });
    const geoResponse = await worker.fetch(geo, env);
    assert.equal(geoResponse.status, 200);
    assert.equal((await geoResponse.json()).sha, sha);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
