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
  const receipt = releaseDeployment.ownerMaintenanceRefresh;
  const baseline = [{ name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" }];
  let previous;
  let bindings = baseline;
  if (receipt.providerBindingsIdentical === false) {
    for (let i = 1; i < receipt.bindingCountPreserved; i++)
      baseline.push({ name: "FIXTURE_" + i, text: "unchanged" });
    previous = {
      id: receipt.previousServingOwnerVersion,
      resources: { bindings: baseline },
    };
    if (["catalog-query-reader-sync", "legacy-audio-domain-serving"].includes(receipt.transition)) {
      baseline[1] = {
        name: "OPS_HTTP_BUFFER",
        type: "queue",
        queue_name: "cove-ops-http-buffer-v1",
      };
      baseline[2] = { name: "COVE_OPS_HTTP_BUFFER_ENABLED", type: "plain_text", text: "1" };
      baseline[3] = {
        name: "COVE_CATALOG_SHADOW_SOURCE_ENABLED",
        type: "plain_text",
        text: "1",
      };
      baseline[4] = { name: "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256", type: "secret_text" };
      baseline[5] = {
        name: "CATALOG_SHADOW_READER",
        type: "service",
        service: "cove-catalog-shadow-reader",
        environment: "production",
      };
      baseline[6] = { name: "CATALOG_SHADOW_PROBE_TOKEN", type: "secret_text" };
      baseline[7] = {
        name: "COVE_CATALOG_SHADOW_SERVING_ENABLED",
        type: "plain_text",
        text: "1",
      };
      const target = releaseDeployment.legacyAudioIsolationEnrollment.targetDb;
      bindings = [
        ...baseline,
        { name: "LEGACY_AUDIO_DB", type: "d1", id: target, database_id: target },
        { name: "COVE_LEGACY_AUDIO_ENABLED", type: "plain_text", text: "1" },
        { name: "COVE_LEGACY_AUDIO_DB_ID", type: "plain_text", text: target },
      ];
      if (receipt.transition === "catalog-query-reader-sync") {
        baseline.splice(-3, 3, ...bindings.slice(-3));
        bindings = [...baseline];
        for (const [name, id] of [
          ["CATALOG_QUERY_DB", releaseDeployment.relationalCatalog.targetDb],
          ["READER_STATE_DB", releaseDeployment.readerSync.targetDb],
        ]) {
          bindings.push(
            { name, type: "d1", id, database_id: id },
            { name: "COVE_" + name + "_ID", type: "plain_text", text: id },
          );
        }
      }
    } else if (receipt.transition === "catalog-shadow-reader-serving") {
      baseline[1] = {
        name: "OPS_HTTP_BUFFER",
        type: "queue",
        queue_name: "cove-ops-http-buffer-v1",
      };
      baseline[2] = { name: "COVE_OPS_HTTP_BUFFER_ENABLED", type: "plain_text", text: "1" };
      baseline[3] = {
        name: "COVE_CATALOG_SHADOW_SOURCE_ENABLED",
        type: "plain_text",
        text: "1",
      };
      baseline[4] = { name: "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256", type: "secret_text" };
      bindings = [
        ...baseline,
        {
          name: "CATALOG_SHADOW_READER",
          type: "service",
          service: "cove-catalog-shadow-reader",
          environment: "production",
        },
        { name: "CATALOG_SHADOW_PROBE_TOKEN", type: "secret_text" },
        { name: "COVE_CATALOG_SHADOW_SERVING_ENABLED", type: "plain_text", text: "1" },
      ];
    } else if (receipt.transition === "catalog-shadow-source-only") {
      baseline[1] = {
        name: "OPS_HTTP_BUFFER",
        type: "queue",
        queue_name: "cove-ops-http-buffer-v1",
      };
      baseline[2] = { name: "COVE_OPS_HTTP_BUFFER_ENABLED", type: "plain_text", text: "1" };
      bindings = [
        ...baseline,
        { name: "COVE_CATALOG_SHADOW_SOURCE_ENABLED", type: "plain_text", text: "1" },
        { name: "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256", type: "secret_text" },
      ];
    } else {
      bindings = [
        ...baseline,
        { name: "OPS_HTTP_BUFFER", type: "queue", queue_name: "cove-ops-http-buffer-v1" },
        { name: "COVE_OPS_HTTP_BUFFER_ENABLED", type: "plain_text", text: "1" },
      ];
    }
  }
  if (releaseDeployment.catalogRefreshEnrollment) {
    bindings.push({ name: "COVE_CATALOG_QUERY_REFRESH_ENABLED", type: "plain_text", text: "1" });
  }
  if (releaseDeployment.readerActivityEnrollment) {
    bindings.push({ name: "COVE_READER_ACTIVITY_ENABLED", type: "plain_text", text: "1" });
  }
  if (releaseDeployment.directShelfEnrollment) {
    bindings.push({
      name: "COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED",
      type: "plain_text",
      text: "1",
    });
  }
  const positive = releaseDeployment.positiveOwnerRelease;
  if (positive) {
    // The previous serving owner was quarantined; the positive owner flips
    // that flag off and adds exactly one enabling flag.
    const slot = baseline[8];
    baseline[8] = { name: positive.quarantineFlag, type: "plain_text", text: "1" };
    bindings = bindings.map((b) =>
      b === slot ? { name: positive.quarantineFlag, type: "plain_text", text: "0" } : b,
    );
    bindings.push({ name: positive.runtimeFlag, type: "plain_text", text: "1" });
  }
  const active = { versionId: id, percentage: 100, bindings };
  const version = {
    id,
    annotations: { "workers/commit_sha": sourceSha },
    resources: {
      script: {
        etag,
        named_handlers: [
          { name: "CoveStorefrontReadEntrypoint", handlers: ["fetch"] },
          { name: "CoveCatalogShadowSource", handlers: ["fetch"] },
        ],
      },
    },
  };
  assertReviewedServingOwner(active, version, releaseDeployment, previous);
  if (positive) {
    for (const mutate of [
      (b) =>
        b.splice(
          b.findIndex((x) => x.name === positive.runtimeFlag),
          1,
        ),
      (b) => (b.find((x) => x.name === positive.runtimeFlag).text = "0"),
      (b) => (b.find((x) => x.name === positive.quarantineFlag).text = "1"),
    ]) {
      const altered = structuredClone(active);
      mutate(altered.bindings);
      assert.throws(() =>
        assertReviewedServingOwner(altered, version, releaseDeployment, previous),
      );
    }
    const drift = structuredClone(releaseDeployment);
    drift.positiveOwnerRelease.sourceSha = "0".repeat(40);
    assert.throws(() => assertReviewedServingOwner(active, version, drift, previous));
  }
  if (releaseDeployment.directShelfEnrollment) {
    const altered = structuredClone(active);
    altered.bindings.find((b) => b.name === "COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED").text =
      "0";
    assert.throws(() => assertReviewedServingOwner(altered, version, releaseDeployment, previous));
    const mismatch = structuredClone(releaseDeployment);
    mismatch.directShelfEnrollment.frontendVersion = "wrong";
    assert.throws(() => assertReviewedServingOwner(active, version, mismatch, previous));
  }
  if (releaseDeployment.catalogRefreshEnrollment) {
    for (const mutate of [
      (a, m) => {
        a.bindings.find((b) => b.name === "COVE_CATALOG_QUERY_REFRESH_ENABLED").text = "0";
      },
      (a, m) => {
        m.catalogRefreshEnrollment.hostedAcceptancePassed = false;
      },
      (a, m) => {
        m.catalogRefreshEnrollment.scheduledTickVerified = false;
      },
      (a, m) => {
        m.catalogRefreshEnrollment.servingOwnerVersion = "wrong";
      },
      (a, m) => {
        delete m.catalogRefreshEnrollment;
      },
      (a, m) => {
        m.catalogRefreshEnrollment.targetDb = m.primaryD1;
      },
    ]) {
      const a = structuredClone(active),
        m = structuredClone(releaseDeployment);
      mutate(a, m);
      assert.throws(() => assertReviewedServingOwner(a, version, m, previous));
    }
  }
  if (releaseDeployment.readerActivityEnrollment) {
    for (const mutate of [
      (a, m) => {
        a.bindings.find((b) => b.name === "COVE_READER_ACTIVITY_ENABLED").text = "0";
      },
      (a, m) => {
        delete m.readerActivityEnrollment;
      },
      (a, m) => {
        m.readerActivityEnrollment.sourceSealed = false;
      },
      (a, m) => {
        m.readerActivityEnrollment.targetActive = false;
      },
      (a, m) => {
        m.readerActivityEnrollment.targetDb = m.primaryD1;
      },
      (a, m) => {
        m.readerActivityEnrollment.sameRoutingRollbackVersion = "wrong";
      },
      (a, m) => {
        m.readerActivityEnrollment.nativeOwnerRouteRegressionPassed = false;
      },
    ]) {
      const a = structuredClone(active),
        m = structuredClone(releaseDeployment);
      mutate(a, m);
      assert.throws(() => assertReviewedServingOwner(a, version, m, previous));
    }
  }
  if (previous) {
    for (const mutate of [
      (a, p, m) => {
        a.bindings[1].text = "changed";
      },
      (a, p, m) => {
        const enabled = a.bindings.find(
          (b) =>
            b.name ===
            (receipt.transition === "catalog-shadow-source-only"
              ? "COVE_CATALOG_SHADOW_SOURCE_ENABLED"
              : "COVE_OPS_HTTP_BUFFER_ENABLED"),
        );
        enabled.text = "0";
      },
      (a, p, m) => {
        a.bindings.find((b) => b.name === "OPS_HTTP_BUFFER").queue_name = "wrong";
      },
      (a, p, m) => {
        a.bindings.push({ name: "NEW_DB", type: "d1" });
      },
      (a, p, m) => {
        p.id = "wrong";
      },
      (a, p, m) => {
        m.ownerMaintenanceRefresh.queue.maxConcurrency = 2;
      },
      (a, p, m) => {
        m.ownerMaintenanceRefresh.queue.liveDeliveryVerified = false;
      },
    ]) {
      const a = structuredClone(active);
      const p = structuredClone(previous);
      const m = structuredClone(releaseDeployment);
      mutate(a, p, m);
      assert.throws(() => assertReviewedServingOwner(a, version, m, p));
    }
    assert.throws(() => assertReviewedServingOwner(active, version, releaseDeployment));
    if (["catalog-query-reader-sync", "legacy-audio-domain-serving"].includes(receipt.transition)) {
      for (const [name, field, value] of [
        ["LEGACY_AUDIO_DB", "id", "wrong"],
        ["LEGACY_AUDIO_DB", "database_id", "wrong"],
        ["COVE_LEGACY_AUDIO_ENABLED", "text", "0"],
        ["COVE_LEGACY_AUDIO_DB_ID", "text", "wrong"],
      ]) {
        const a = structuredClone(active);
        a.bindings.find((binding) => binding.name === name)[field] = value;
        assert.throws(() => assertReviewedServingOwner(a, version, releaseDeployment, previous));
      }
      for (const key of ["sourceSealed", "targetActive", "rollbackRequiresReconciliation"]) {
        const m = structuredClone(releaseDeployment);
        m.legacyAudioIsolationEnrollment[key] = false;
        assert.throws(() => assertReviewedServingOwner(active, version, m, previous));
      }
    }
    if (receipt.transition === "catalog-query-reader-sync") {
      for (const binding of receipt.addedBindings) {
        const a = structuredClone(active);
        const b = a.bindings.find((row) => row.name === binding);
        if (b.type === "d1") b.database_id = "wrong";
        else b.text = "wrong";
        assert.throws(() => assertReviewedServingOwner(a, version, releaseDeployment, previous));
      }
    }
    if (receipt.transition === "catalog-shadow-reader-serving") {
      for (const [name, field, value] of [
        ["CATALOG_SHADOW_READER", "service", "wrong"],
        ["CATALOG_SHADOW_PROBE_TOKEN", "type", "plain_text"],
        ["COVE_CATALOG_SHADOW_SERVING_ENABLED", "text", "0"],
      ]) {
        const a = structuredClone(active);
        a.bindings.find((binding) => binding.name === name)[field] = value;
        assert.throws(() => assertReviewedServingOwner(a, version, releaseDeployment, previous));
      }
    }
  }
});
