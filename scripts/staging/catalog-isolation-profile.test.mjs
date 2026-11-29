import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  detachedCatalog as qa,
  catalogIsolationProfile,
  stageStorageProfile,
} from "./catalog-isolation-profile.mjs";
import { requireNoPrimaryD1PreviewBinding } from "../performance/real-catalog-snapshot-safety.mjs";
import { createIsolatedPresentationReader } from "./isolated-presentation-read.mjs";
import { verifyGeoEdgeIngress } from "./verify-geo-edge-ingress.mjs";
const env = () => ({
  COVE_DETACHED_CATALOG_ACCEPTANCE: "1",
  CLOUDFLARE_ACCOUNT_ID: qa.account,
  COVE_REAL_CATALOG_SNAPSHOT_D1_ID: qa.snapshot,
  COVE_REAL_CATALOG_SNAPSHOT_D1_NAME: qa.snapshotName,
});
const config = () => ({
  account_id: qa.account,
  name: "cove-strangler-real-preview-12345-1",
  d1_databases: [{ binding: "DB", database_id: qa.snapshot, database_name: qa.snapshotName }],
  services: [],
  workers_dev: true,
  preview_urls: false,
  observability: { enabled: false },
  r2_buckets: [{ binding: "PRESENTATION", bucket_name: qa.bucket }],
  kv_namespaces: [{ binding: "PRESENTATION_KV", id: qa.namespace }],
  vars: {
    COVE_STRANGLER_DATABASE_ID: qa.snapshot,
    COVE_STRANGLER_MODE: "isolated-real-catalog",
    COVE_SSR_STAGING: "1",
    FORE_PUBLIC_URL: "https://cove-strangler-real-preview-12345-1." + qa.subdomain + ".workers.dev",
  },
});
test("detached snapshot is inseparable from its QA account, KV and host", () => {
  assert.equal(stageStorageProfile(env()), qa);
  assert.equal(catalogIsolationProfile(qa.snapshot.toUpperCase()), qa);
  assert.equal(requireNoPrimaryD1PreviewBinding(config(), qa.snapshot), true);
  for (const patch of [
    { CLOUDFLARE_ACCOUNT_ID: "d26430caa63ec55f6612e32f36aca5e9" },
    { COVE_REAL_CATALOG_SNAPSHOT_D1_ID: "15ce2ea3-17f8-4d99-9015-a78a6a3af05d" },
    { COVE_REAL_CATALOG_SNAPSHOT_D1_NAME: "cove-production" },
    { COVE_DETACHED_CATALOG_ACCEPTANCE: "true" },
    { COVE_DETACHED_CATALOG_ACCEPTANCE: undefined },
  ])
    assert.throws(() => stageStorageProfile({ ...env(), ...patch }));
  for (const mutate of [
    (c) => {
      delete c.account_id;
    },
    (c) => {
      c.account_id = "d26430caa63ec55f6612e32f36aca5e9";
    },
    (c) => {
      c.kv_namespaces[0].id = "8245d5f2116a445d9571405b41b7c8c3";
    },
    (c) => {
      c.vars.FORE_PUBLIC_URL =
        "https://cove-strangler-real-preview-12345-1.cove-jibrilmohamud.workers.dev";
    },
    (c) => {
      c.d1_databases[0].database_id = "4bd657ac-8789-403e-a28c-93aba8d0a989";
    },
    (c) => {
      c.services = [{ binding: "OWNER", service: "cove-legal-authority-production" }];
    },
    (c) => {
      c.routes = ["covereads.com/*"];
    },
  ]) {
    const candidate = config();
    mutate(candidate);
    assert.throws(() => requireNoPrimaryD1PreviewBinding(candidate, qa.snapshot));
  }
});
test("QA preparation sends SELECTs only to the fixed QA snapshot", async () => {
  let calls = 0;
  const db = createIsolatedPresentationReader({
    readToken: "fixture-read-credential-0000000000",
    source: qa.snapshot,
    sourceName: qa.snapshotName,
    fetchImpl: async (url, init) => {
      calls++;
      assert.equal(
        url,
        `https://api.cloudflare.com/client/v4/accounts/${qa.account}/d1/database/${qa.snapshot}/query`,
      );
      assert.equal(JSON.parse(init.body).sql, "SELECT 1 value");
      return Response.json({
        success: true,
        result: [
          {
            success: true,
            results: [{ value: 1 }],
            meta: { changed_db: false, changes: 0, rows_written: 0 },
          },
        ],
      });
    },
  });
  assert.deepEqual(await db.prepare("SELECT 1 value").first(), { value: 1 });
  assert.throws(() => db.prepare("UPDATE products SET storefront_status='active'"));
  assert.equal(calls, 1);
});
test("hosted workflow uses QA authority and requires the detached protected receipt", () => {
  const workflow = readFileSync(
    ".github/workflows/fast-storefront-real-catalog-acceptance.yml",
    "utf8",
  );
  assert.ok(!workflow.includes("secrets.COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN"));
  for (const pin of [
    qa.snapshot,
    qa.account,
    "secrets.COVE_CF_QA_WORKERS_DEPLOY_TOKEN",
    "secrets.COVE_CF_QA_DATA_PLANE_READ_TOKEN",
    "detached-real-catalog-copy-receipt.mjs --verify",
  ])
    assert.ok(workflow.includes(pin), pin);
  assert.ok(workflow.includes("inputs.reviewed_main_sha == github.sha"));
  assert.ok(workflow.includes("environment: cove-production-release-audit"));
});
test("independent geo probe refuses unrelated accounts before network", async () => {
  for (const host of [
    "covereads.com",
    "cove-strangler-real-preview-1-1.evil.workers.dev",
    "cove-production-owner-verifier.cove-qa-reads.workers.dev",
  ]) {
    let calls = 0;
    await assert.rejects(
      verifyGeoEdgeIngress("https://" + host, "a".repeat(40), () => {
        calls++;
        throw Error("network");
      }),
    );
    assert.equal(calls, 0);
  }
});

test("synthetic presentation storage is pinned to detached QA and refuses ambiguous mode", () => {
  const synthetic = { CLOUDFLARE_ACCOUNT_ID: qa.account, COVE_DETACHED_SYNTHETIC_ACCEPTANCE: "1" };
  assert.equal(stageStorageProfile(synthetic), qa);
  assert.throws(() => stageStorageProfile({ ...synthetic, CLOUDFLARE_ACCOUNT_ID: "wrong" }));
  assert.throws(() => stageStorageProfile({ ...synthetic, COVE_DETACHED_CATALOG_ACCEPTANCE: "1" }));
});
