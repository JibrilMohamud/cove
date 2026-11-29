import assert from "node:assert/strict";

export const detachedCatalog = Object.freeze({
  account: "f51e8ccbc394e2d6016ff8c2c303d54b",
  snapshot: "3d7cea65-e91b-47b7-8496-2af60ae44d82",
  snapshotName: "cove-real-catalog-snapshot-20261125",
  subdomain: "cove-qa-reads",
  namespace: "4ee2b29f7abd40c1b3e9d1b04fd2205c",
  bucket: "cove-strangler-private-presentation-stage",
});
const legacyCatalog = Object.freeze({
  account: "d26430caa63ec55f6612e32f36aca5e9",
  subdomain: "cove-jibrilmohamud",
  namespace: "8245d5f2116a445d9571405b41b7c8c3",
  bucket: "cove-strangler-private-presentation-stage",
});
// Keep archived callers on their original coordinates. Only this immutable
// detached snapshot selects the QA account; no caller-supplied account or host.
export function catalogIsolationProfile(snapshot) {
  return String(snapshot).toLowerCase() === detachedCatalog.snapshot
    ? detachedCatalog
    : legacyCatalog;
}
export function stageStorageProfile(env) {
  assert.ok([undefined, "0", "1"].includes(env.COVE_DETACHED_SYNTHETIC_ACCEPTANCE));
  if (env.COVE_DETACHED_SYNTHETIC_ACCEPTANCE === "1") {
    assert.equal(env.CLOUDFLARE_ACCOUNT_ID, detachedCatalog.account);
    assert.notEqual(env.COVE_DETACHED_CATALOG_ACCEPTANCE, "1");
    return detachedCatalog;
  }
  assert.ok([undefined, "0", "1"].includes(env.COVE_DETACHED_CATALOG_ACCEPTANCE));
  if (env.COVE_DETACHED_CATALOG_ACCEPTANCE === "1") {
    assert.equal(env.CLOUDFLARE_ACCOUNT_ID, detachedCatalog.account);
    assert.equal(env.COVE_REAL_CATALOG_SNAPSHOT_D1_ID, detachedCatalog.snapshot);
    assert.equal(env.COVE_REAL_CATALOG_SNAPSHOT_D1_NAME, detachedCatalog.snapshotName);
    return detachedCatalog;
  }
  assert.equal(env.CLOUDFLARE_ACCOUNT_ID, legacyCatalog.account);
  return legacyCatalog;
}
