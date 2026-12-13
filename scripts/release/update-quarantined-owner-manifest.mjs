import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, renameSync } from "node:fs";
import { assertReviewedServingOwner } from "./owner-first-paint-artifacts.mjs";

// Reconcile an explicit reviewed build only. Observing a new active version
// alone is never authority to bless it. Do not persist bindings or secrets.
export async function reconcileOwner({ request, manifest, receipt }) {
  const { ownerVersion: id, sourceSha, moduleSha256 } = receipt;
  assert.match(sourceSha, /^[a-f0-9]{40}$/);
  assert.match(id, /^[a-f0-9-]{36}$/);
  assert.match(moduleSha256, /^[a-f0-9]{64}$/);
  const { owner, gateway, readOnly } = manifest;
  const get = (path) => request("GET", "/accounts/" + manifest.accountId + "/workers/" + path);
  const script = "scripts/" + owner.script;
  const version = "workers/" + owner.script + "/versions/";
  async function active(name, expected) {
    const d = await get("scripts/" + name + "/deployments");
    assert.deepEqual(
      d.deployments[0].versions.map((v) => [v.version_id, v.percentage]),
      [[expected, 100]],
      name + " allocation drift",
    );
  }
  const [old, next, proof, ingress] = await Promise.all([
    get(version + owner.version),
    get(version + id + "?include=modules"),
    get(script + "/versions/" + id),
    get(script + "/subdomain"),
    active(owner.script, id),
    active(gateway.script, gateway.version),
    active(readOnly.script, readOnly.version),
  ]);
  assert.equal(old.id, owner.version);
  assert.equal(next.id, id);
  assert.equal(ingress.enabled, false);
  assert.equal(ingress.previews_enabled, false);
  const sorted = (v) => v.bindings.slice().sort((a, b) => a.name.localeCompare(b.name));
  // Keep provider values out of assertion errors.
  assert.ok(JSON.stringify(sorted(old)) === JSON.stringify(sorted(next)), "Owner binding drift");
  for (const key of [
    "main_module",
    "compatibility_date",
    "compatibility_flags",
    "limits",
    "placement",
    "usage_model",
    "cache_options",
  ])
    assert.deepEqual(next[key], old[key], "Owner configuration drift " + key);
  assert.equal(next.modules.length, 1);
  assert.equal(next.modules[0].name, "owner.mjs");
  assert.equal(next.main_module, "owner.mjs");
  const bytes = Buffer.from(next.modules[0].content_base64, "base64");
  assert.equal(createHash("sha256").update(bytes).digest("hex"), moduleSha256);
  const result = structuredClone(manifest);
  result.owner.version = id;
  result.owner.moduleSha256 = moduleSha256;
  result.owner.firstPaintProviderIdentity = { etag: proof.resources.script.etag, sourceSha };
  result.ownerMaintenanceRefresh = {
    sourceSha,
    previousServingOwnerVersion: owner.version,
    bindingCountPreserved: next.bindings.length,
    providerBindingsIdentical: true,
    providerVersionObservedAt: new Date().toISOString(),
    activeTrafficPercent: 100,
    providerModuleHashVerified: true,
    providerVersionPreviewsDisabled: true,
  };
  assertReviewedServingOwner(
    { versionId: id, percentage: 100, bindings: next.bindings },
    proof,
    result,
  );
  await active(owner.script, id);
  return result;
}
export function persistReviewedDeployment(before, after) {
  const url = new URL("../../docs/architecture/release-deployment.json", import.meta.url);
  const tmp = new URL(url.href + "." + process.pid + ".tmp");
  assert.deepEqual(JSON.parse(readFileSync(url, "utf8")), before, "Local manifest changed");
  writeFileSync(tmp, JSON.stringify(after, null, 2) + "\n", { flag: "wx" });
  renameSync(tmp, url);
}
