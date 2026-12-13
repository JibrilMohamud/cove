import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { constants, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

const built = ".output/owner-first-paint";
const modules = ["read.mjs", "__cove_first_paint_ui_catalog.mjs"];

export function retainedOwnerDirectory(env = process.env) {
  assert.ok(env.RUNNER_TEMP && isAbsolute(env.RUNNER_TEMP), "Absolute runner temp required");
  return join(env.RUNNER_TEMP, "cove-owner-first-paint");
}

// This is the exact currently serving owner, NOT evidence that a locally
// rebuilt split module is byte-for-byte deployed. The existing split-build
// digest check remains available for candidate module promotion.
export function assertReviewedServingOwner(active, version, manifest) {
  assert.equal(manifest.cutoverVerified, true);
  assert.equal(manifest.owner.enabled, true);
  assert.equal(active.versionId, manifest.owner.version, "Reviewed owner version drift");
  assert.equal(active.percentage, 100);
  assert.equal(version.id, manifest.owner.version);
  const proof = manifest.owner.firstPaintProviderIdentity;
  assert.match(proof?.etag || "", /^[a-f0-9]{64}$/);
  assert.match(proof?.sourceSha || "", /^[a-f0-9]{40}$/);
  // runtimeRefresh records the earlier cutover and remains rollback evidence.
  const receipt = manifest.ownerMaintenanceRefresh;
  assert.equal(proof.sourceSha, receipt?.sourceSha, "Owner build receipt drift");
  assert.equal(receipt.activeTrafficPercent, 100);
  assert.equal(receipt.providerModuleHashVerified, true);
  assert.equal(receipt.providerBindingsIdentical, true);
  assert.equal(receipt.providerVersionPreviewsDisabled, true);
  assert.equal(
    version.resources?.script?.etag,
    proof.etag,
    "Reviewed owner provider identity drift",
  );
  assert.equal(version.annotations?.["workers/commit_sha"], proof.sourceSha);
  const entrypoint = version.resources?.script?.named_handlers?.find(
    (handler) => handler.name === "CoveStorefrontReadEntrypoint",
  );
  assert.ok(entrypoint?.handlers?.includes("fetch"), "Reviewed owner fetch entrypoint missing");
  assert.equal(
    active.bindings.find((binding) => binding.name === "COVE_RIGHTS_OWNER_ENABLED")?.text,
    "1",
    "Reviewed owner is disabled",
  );
}

export function splitOwnerBuildMessage(directory) {
  const [read, ui] = modules.map((name) =>
    createHash("sha256")
      .update(readFileSync(join(directory, name)))
      .digest("hex"),
  );
  return "cove-first-paint-split-ui-v1 read=" + read + " ui=" + ui;
}

// Store the exact verified artifacts outside Nitro's disposable output.
// Never overwrite a previous receipt, silently rebuild, or accept a missing module.
export function retainOwnerArtifacts(source, destination) {
  const expected = splitOwnerBuildMessage(source);
  mkdirSync(destination);
  for (const name of modules)
    copyFileSync(join(source, name), join(destination, name), constants.COPYFILE_EXCL);
  assert.equal(splitOwnerBuildMessage(destination), expected);
  return expected;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const destination = retainedOwnerDirectory();
  if (process.argv[2] === "retain") {
    retainOwnerArtifacts(built, destination);
  } else {
    assert.equal(process.argv[2], "compare");
    assert.equal(splitOwnerBuildMessage(destination), splitOwnerBuildMessage(built));
  }
  console.log("PASS: retained reviewed owner modules match the build");
}
