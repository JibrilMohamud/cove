import { releaseDeployment } from "./release-deployment.mjs";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  retainedOwnerDirectory,
  retainOwnerArtifacts,
  splitOwnerBuildMessage,
  assertReviewedServingOwner,
} from "./owner-first-paint-artifacts.mjs";

test("pre-build and post-build owner checks use the same retained module bytes", () => {
  const root = mkdtempSync(join(tmpdir(), "cove-owner-artifact-lifecycle-"));
  try {
    const output = join(root, "workspace", ".output");
    const source = join(output, "owner-first-paint");
    const runnerTemp = join(root, "runner-temp");
    mkdirSync(source, { recursive: true });
    mkdirSync(runnerTemp);
    const destination = retainedOwnerDirectory({ RUNNER_TEMP: runnerTemp });
    writeFileSync(join(source, "read.mjs"), "export const read = 1;");
    writeFileSync(join(source, "__cove_first_paint_ui_catalog.mjs"), "export const ui = 2;");
    const expected = splitOwnerBuildMessage(source);
    assert.equal(retainOwnerArtifacts(source, destination), expected);
    assert.equal(splitOwnerBuildMessage(destination), expected);
    // Model the destructive frontend build followed by a different output tree.
    rmSync(output, { recursive: true });
    mkdirSync(join(output, "server"), { recursive: true });
    assert.throws(() => splitOwnerBuildMessage(source), { code: "ENOENT" });
    assert.equal(splitOwnerBuildMessage(destination), expected);
    writeFileSync(join(destination, "read.mjs"), "export const read = 3;");
    assert.notEqual(splitOwnerBuildMessage(destination), expected);
    rmSync(join(destination, "__cove_first_paint_ui_catalog.mjs"));
    assert.throws(() => splitOwnerBuildMessage(destination), { code: "ENOENT" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("artifact verification requires an absolute runner directory", () => {
  assert.throws(() => retainedOwnerDirectory({}));
  assert.throws(() => retainedOwnerDirectory({ RUNNER_TEMP: ".output" }));
});

test("current-owner staging pins provider identity and source, not obsolete split-build label", () => {
  const id = "a".repeat(8) + "-aaaa-aaaa-aaaa-" + "a".repeat(12);
  const sourceSha = "b".repeat(40);
  const etag = "c".repeat(64);
  const manifest = {
    cutoverVerified: true,
    owner: { enabled: true, version: id, firstPaintProviderIdentity: { etag, sourceSha } },
    runtimeRefresh: { sourceSha: "0".repeat(40) },
    ownerMaintenanceRefresh: {
      sourceSha,
      activeTrafficPercent: 100,
      providerModuleHashVerified: true,
      providerBindingsIdentical: true,
      providerVersionPreviewsDisabled: true,
    },
  };
  const active = {
    versionId: id,
    percentage: 100,
    bindings: [{ name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" }],
  };
  const version = {
    id,
    annotations: { "workers/commit_sha": sourceSha, "workers/message": "unrelated release label" },
    resources: {
      script: {
        etag,
        named_handlers: [{ name: "CoveStorefrontReadEntrypoint", handlers: ["fetch"] }],
      },
    },
  };
  assert.doesNotThrow(() => assertReviewedServingOwner(active, version, manifest));
  for (const mutate of [
    (a, v, m) => {
      a.versionId = "other";
    },
    (a, v, m) => {
      a.percentage = 99;
    },
    (a, v, m) => {
      a.bindings[0].text = "0";
    },
    (a, v, m) => {
      v.id = "other";
    },
    (a, v, m) => {
      v.resources.script.etag = "d".repeat(64);
    },
    (a, v, m) => {
      v.annotations["workers/commit_sha"] = "d".repeat(40);
    },
    (a, v, m) => {
      v.resources.script.named_handlers = [];
    },
    (a, v, m) => {
      delete m.owner.firstPaintProviderIdentity;
    },
    (a, v, m) => {
      m.ownerMaintenanceRefresh.sourceSha = "d".repeat(40);
    },
    (a, v, m) => {
      delete m.ownerMaintenanceRefresh;
    },
    (a, v, m) => {
      m.ownerMaintenanceRefresh.providerBindingsIdentical = false;
    },
    (a, v, m) => {
      m.ownerMaintenanceRefresh.providerModuleHashVerified = false;
    },
    (a, v, m) => {
      m.ownerMaintenanceRefresh.providerVersionPreviewsDisabled = false;
    },
    (a, v, m) => {
      m.ownerMaintenanceRefresh.activeTrafficPercent = 99;
    },
    (a, v, m) => {
      m.cutoverVerified = false;
    },
  ]) {
    const [a, v, m] = structuredClone([active, version, manifest]);
    mutate(a, v, m);
    assert.throws(() => assertReviewedServingOwner(a, v, m));
  }
});

test("repository manifest satisfies the same identity contract as the live verifier", () => {
  const {
    version: id,
    firstPaintProviderIdentity: { etag, sourceSha },
  } = releaseDeployment.owner;
  assertReviewedServingOwner(
    {
      versionId: id,
      percentage: 100,
      bindings: [{ name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" }],
    },
    {
      id,
      annotations: { "workers/commit_sha": sourceSha },
      resources: {
        script: {
          etag,
          named_handlers: [{ name: "CoveStorefrontReadEntrypoint", handlers: ["fetch"] }],
        },
      },
    },
    releaseDeployment,
  );
});
