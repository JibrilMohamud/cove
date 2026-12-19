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
export function assertReviewedServingOwner(active, version, manifest, previousVersion) {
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
  // The positive owner release is a flag-only promotion of the same binding
  // set: it records its own build, while the maintenance receipt remains the
  // binding-history evidence for everything else.
  const positive = manifest.positiveOwnerRelease;
  if (positive) {
    assert.equal(positive.ownerVersion, manifest.owner.version, "Positive owner release drift");
    assert.equal(positive.sourceSha, proof.sourceSha, "Positive owner build drift");
    assert.equal(positive.moduleSha256, manifest.owner.moduleSha256);
    assert.equal(positive.runtimeFlag, "COVE_PRODUCTION_POSITIVE_OWNER_ENABLED");
    assert.equal(positive.quarantineFlag, "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED");
    assert.equal(manifest.classification.quarantine, false);
    assert.deepEqual(
      active.bindings.find((b) => b.name === positive.quarantineFlag),
      { name: positive.quarantineFlag, type: "plain_text", text: "0" },
    );
  } else assert.equal(proof.sourceSha, receipt?.sourceSha, "Owner build receipt drift");
  assert.equal(receipt.activeTrafficPercent, 100);
  assert.equal(receipt.providerModuleHashVerified, true);
  const isolated = receipt.transition === "catalog-query-reader-sync";
  if (isolated || receipt.transition === "legacy-audio-domain-serving") {
    const audio = manifest.legacyAudioIsolationEnrollment;
    assert.equal(receipt.providerBindingsIdentical, false);
    if (isolated) {
      const q = manifest.relationalCatalog;
      const reader = manifest.readerSync;
      assert.equal(q.targetDb, "bbcc3141-9d92-4799-b30d-9b99d6e5529d");
      assert.equal(reader.targetDb, "4c970037-20e6-45fb-a117-ee17658c2aab");
      assert.equal(q.rows, 1025511);
      assert.equal(q.documents, 82247);
      assert.equal(q.indexed, 82246);
      assert.equal(q.servingOwnerVersion, manifest.owner.version);
      assert.equal(reader.servingOwnerVersion, manifest.owner.version);
      assert.equal(reader.sourceSealed, true);
      assert.equal(reader.targetActive, true);
      assert.equal(reader.rollbackRequiresReconciliation, true);
      assert.equal(
        manifest.audioServingOwnerMaintenanceRefresh.transition,
        "legacy-audio-domain-serving",
      );
      assert.equal(receipt.previousServingOwnerVersion, "dcebca71-68ca-497f-b41a-ae389b1ae6b6");
      assert.deepEqual(receipt.addedBindings, [
        "CATALOG_QUERY_DB",
        "COVE_CATALOG_QUERY_DB_ID",
        "READER_STATE_DB",
        "COVE_READER_STATE_DB_ID",
      ]);
      for (const [name, id] of [
        ["CATALOG_QUERY_DB", q.targetDb],
        ["READER_STATE_DB", reader.targetDb],
      ]) {
        assert.deepEqual(
          active.bindings.find((b) => b.name === name),
          { name, type: "d1", id, database_id: id },
        );
        const flag = "COVE_" + name + "_ID";
        assert.deepEqual(
          active.bindings.find((b) => b.name === flag),
          { name: flag, type: "plain_text", text: id },
        );
      }
    } else
      assert.deepEqual(receipt.addedBindings, [
        "LEGACY_AUDIO_DB",
        "COVE_LEGACY_AUDIO_ENABLED",
        "COVE_LEGACY_AUDIO_DB_ID",
      ]);
    assert.equal(previousVersion?.id, receipt.previousServingOwnerVersion);
    const before = previousVersion.resources?.bindings;
    assert.ok(Array.isArray(before));
    assert.equal(before.length, isolated ? 61 : 58);
    assert.equal(receipt.bindingCountPreserved, isolated ? 61 : 58);
    assert.equal(receipt.totalBindingCount, isolated ? 65 : 61);
    const extra = [];
    if (isolated && manifest.catalogRefreshEnrollment) {
      const refresh = manifest.catalogRefreshEnrollment;
      assert.equal(refresh.servingOwnerVersion, manifest.owner.version);
      assert.equal(refresh.sourceDb, manifest.primaryD1);
      assert.equal(refresh.targetDb, manifest.relationalCatalog.targetDb);
      assert.equal(refresh.sourceJournalInstalled, true);
      assert.equal(refresh.hostedAcceptancePassed, true);
      assert.equal(refresh.hostedCleanupVerified, true);
      assert.match(refresh.hostedAcceptanceSha, /^[a-f0-9]{40}$/);
      assert.match(refresh.hostedArtifactSha256, /^[a-f0-9]{64}$/);
      assert.ok(
        Number.isSafeInteger(refresh.hostedAcceptanceRunId) && refresh.hostedAcceptanceRunId > 0,
      );
      assert.equal(refresh.scheduledTickVerified, true);
      assert.equal(refresh.runtimeFlag, "COVE_CATALOG_QUERY_REFRESH_ENABLED");
      extra.push(refresh.runtimeFlag);
      assert.deepEqual(
        active.bindings.find((b) => b.name === refresh.runtimeFlag),
        { name: refresh.runtimeFlag, type: "plain_text", text: "1" },
      );
    }
    if (isolated && manifest.readerActivityEnrollment) {
      const activity = manifest.readerActivityEnrollment;
      assert.equal(activity.servingOwnerVersion, manifest.owner.version);
      assert.equal(activity.sourceDb, manifest.primaryD1);
      assert.equal(activity.targetDb, manifest.readerSync.targetDb);
      assert.equal(activity.sourceSealed, true);
      assert.equal(activity.targetActive, true);
      assert.equal(activity.emptySourceVerified, true);
      assert.equal(activity.hostedAcceptancePassed, true);
      assert.equal(
        activity.hostedAcceptanceRunId,
        manifest.catalogRefreshEnrollment.hostedAcceptanceRunId,
      );
      assert.equal(activity.nativeOwnerRouteRegressionPassed, true);
      assert.equal(activity.rollbackRequiresReconciliation, true);
      assert.equal(activity.sameRoutingRollbackVersion, manifest.rollback.ownerVersion);
      assert.equal(activity.runtimeFlag, "COVE_READER_ACTIVITY_ENABLED");
      extra.push(activity.runtimeFlag);
      assert.deepEqual(
        active.bindings.find((b) => b.name === activity.runtimeFlag),
        { name: activity.runtimeFlag, type: "plain_text", text: "1" },
      );
    }
    if (isolated && manifest.directShelfEnrollment) {
      const shelf = manifest.directShelfEnrollment;
      assert.equal(shelf.ownerVersion, manifest.owner.version);
      assert.equal(shelf.frontendVersion, manifest.frontend.version);
      assert.equal(shelf.authorityNamespace, manifest.legalNamespace);
      if (!positive) assert.equal(shelf.sourceSha, proof.sourceSha);
      assert.equal(shelf.sourceSha, manifest.frontend.sourceSha);
      assert.equal(shelf.localizationRevisionFlag, "COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED");
      assert.deepEqual(
        active.bindings.find((b) => b.name === shelf.localizationRevisionFlag),
        {
          name: shelf.localizationRevisionFlag,
          type: "plain_text",
          text: "1",
        },
      );
      extra.push(shelf.localizationRevisionFlag);
    }
    if (positive) {
      assert.deepEqual(
        active.bindings.find((b) => b.name === positive.runtimeFlag),
        { name: positive.runtimeFlag, type: "plain_text", text: "1" },
      );
      extra.push(positive.runtimeFlag, positive.quarantineFlag);
    }
    // The quarantine flag is part of the base set; only the new flag adds one.
    const counted = extra.length - (positive ? 1 : 0);
    assert.equal(active.bindings.length, (isolated ? 65 : 61) + counted);
    const ordered = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name));
    assert.equal(
      new Set(active.bindings.map((b) => b.name)).size,
      (isolated ? 65 : 61) + counted,
    );
    assert.deepEqual(
      ordered(
        active.bindings.filter(
          (b) => !receipt.addedBindings.includes(b.name) && !extra.includes(b.name),
        ),
      ),
      ordered(before.filter((b) => !(positive && b.name === positive.quarantineFlag))),
      "Existing owner binding changed",
    );
    assert.equal(audio?.sourceDb, manifest.primaryD1);
    assert.equal(audio?.targetDb, "5010a8f5-2e84-4691-89e0-5af6cb8825a6");
    assert.notEqual(audio.targetDb, manifest.primaryD1);
    assert.notEqual(audio.targetDb, manifest.catalogIsolationEnrollment?.sync?.targetDb);
    assert.deepEqual(
      active.bindings.find((b) => b.name === "LEGACY_AUDIO_DB"),
      {
        name: "LEGACY_AUDIO_DB",
        type: "d1",
        id: audio.targetDb,
        database_id: audio.targetDb,
      },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_LEGACY_AUDIO_ENABLED"),
      { name: "COVE_LEGACY_AUDIO_ENABLED", type: "plain_text", text: "1" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_LEGACY_AUDIO_DB_ID"),
      { name: "COVE_LEGACY_AUDIO_DB_ID", type: "plain_text", text: audio.targetDb },
    );
    assert.equal(audio.servingOwnerVersion, manifest.owner.version);
    assert.equal(audio.sourceSealed, true);
    assert.equal(audio.targetActive, true);
    assert.equal(audio.rollbackRequiresReconciliation, true);
    assert.equal(audio.playbackErasureGuardVerified, true);
    assert.equal(audio.verifiedRows, 3758);
    assert.equal(audio.verifiedAtMs, Date.parse("2026-12-13T22:06:48.381Z"));
    assert.deepEqual(
      audio.verifiedTables.map(({ table, rows }) => [table, rows]),
      [
        ["audio_editions", 56],
        ["audio_jobs", 2872],
        ["audio_timing", 96],
        ["audio_media_checks", 734],
        ["audio_compute_budgets", 0],
        ["playback", 0],
      ],
    );
    for (const row of audio.verifiedTables) assert.match(row.sha256, /^[a-f0-9]{64}$/);
    assert.equal(audio.activeJobLeasesAtCutover, 0);
    assert.equal(audio.temporaryWriteHoldRemoved, true);
    const catalog = manifest.catalogIsolationEnrollment;
    assert.equal(
      catalog?.servingOwnerVersion,
      (isolated ? manifest.audioServingOwnerMaintenanceRefresh : receipt)
        .previousServingOwnerVersion,
    );
    assert.equal(catalog.customerServingEnabled, true);
    assert.equal(catalog.activeGenerationVerified, true);
    assert.equal(catalog.liveIndependentServingVerified, true);
    assert.equal(catalog.activeGeneration?.verifiedRows, 82247);
    assert.equal(catalog.sync?.primaryBound, false);
    assert.equal(catalog.reader?.primaryBound, false);
    assert.deepEqual(
      active.bindings.find((b) => b.name === "CATALOG_SHADOW_READER"),
      {
        name: "CATALOG_SHADOW_READER",
        type: "service",
        service: "cove-catalog-shadow-reader",
        environment: "production",
      },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "CATALOG_SHADOW_PROBE_TOKEN"),
      { name: "CATALOG_SHADOW_PROBE_TOKEN", type: "secret_text" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SERVING_ENABLED"),
      { name: "COVE_CATALOG_SHADOW_SERVING_ENABLED", type: "plain_text", text: "1" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SOURCE_ENABLED"),
      { name: "COVE_CATALOG_SHADOW_SOURCE_ENABLED", type: "plain_text", text: "1" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256"),
      { name: "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256", type: "secret_text" },
    );
    assert.ok(
      version.resources?.script?.named_handlers
        ?.find((handler) => handler.name === "CoveCatalogShadowSource")
        ?.handlers?.includes("fetch"),
    );
    assert.equal(receipt.queue?.liveDeliveryVerified, true);
    assert.equal(receipt.queue?.maxConcurrency, 1);
  } else if (
    ["catalog-shadow-source-only", "catalog-shadow-reader-serving"].includes(receipt.transition)
  ) {
    const serving = receipt.transition === "catalog-shadow-reader-serving";
    assert.equal(receipt.providerBindingsIdentical, false);
    assert.deepEqual(
      receipt.addedBindings,
      serving
        ? [
            "CATALOG_SHADOW_READER",
            "CATALOG_SHADOW_PROBE_TOKEN",
            "COVE_CATALOG_SHADOW_SERVING_ENABLED",
          ]
        : ["COVE_CATALOG_SHADOW_SOURCE_ENABLED", "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256"],
    );
    assert.match(receipt.previousServingOwnerVersion || "", /^[a-f0-9-]{36}$/);
    assert.equal(previousVersion?.id, receipt.previousServingOwnerVersion);
    const before = previousVersion.resources?.bindings;
    assert.ok(Array.isArray(before));
    assert.equal(before.length, receipt.bindingCountPreserved);
    assert.equal(active.bindings.length, receipt.totalBindingCount);
    assert.equal(receipt.totalBindingCount, before.length + (serving ? 3 : 2));
    const ordered = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name));
    assert.equal(new Set(active.bindings.map((b) => b.name)).size, active.bindings.length);
    assert.deepEqual(
      ordered(active.bindings.filter((b) => !receipt.addedBindings.includes(b.name))),
      ordered(before),
      "Existing owner binding changed",
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SOURCE_ENABLED"),
      { name: "COVE_CATALOG_SHADOW_SOURCE_ENABLED", type: "plain_text", text: "1" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256"),
      { name: "COVE_CATALOG_SHADOW_SOURCE_TOKEN_SHA256", type: "secret_text" },
    );
    if (serving) {
      assert.deepEqual(
        active.bindings.find((b) => b.name === "CATALOG_SHADOW_READER"),
        {
          name: "CATALOG_SHADOW_READER",
          type: "service",
          service: "cove-catalog-shadow-reader",
          environment: "production",
        },
      );
      assert.deepEqual(
        active.bindings.find((b) => b.name === "CATALOG_SHADOW_PROBE_TOKEN"),
        { name: "CATALOG_SHADOW_PROBE_TOKEN", type: "secret_text" },
      );
      assert.deepEqual(
        active.bindings.find((b) => b.name === "COVE_CATALOG_SHADOW_SERVING_ENABLED"),
        { name: "COVE_CATALOG_SHADOW_SERVING_ENABLED", type: "plain_text", text: "1" },
      );
      assert.equal(manifest.catalogIsolationEnrollment?.activeGenerationVerified, true);
      assert.equal(manifest.catalogIsolationEnrollment?.liveIndependentServingVerified, true);
      assert.equal(manifest.catalogIsolationEnrollment?.activeGeneration?.verifiedRows, 82247);
    } else {
      assert.ok(!active.bindings.some((b) => b.name === "CATALOG_SHADOW_READER"));
    }
    const source = version.resources?.script?.named_handlers?.find(
      (handler) => handler.name === "CoveCatalogShadowSource",
    );
    assert.ok(source?.handlers?.includes("fetch"), "Reviewed catalog source handler missing");
    assert.equal(manifest.catalogIsolationEnrollment?.customerServingEnabled, serving);
    assert.equal(manifest.catalogIsolationEnrollment?.sync?.primaryBound, false);
    assert.equal(manifest.catalogIsolationEnrollment?.reader?.primaryBound, false);
    assert.equal(
      manifest.catalogIsolationEnrollment?.sourceOnlyOwnerVersion,
      serving ? receipt.previousServingOwnerVersion : manifest.owner.version,
    );
    assert.equal(receipt.queue?.liveDeliveryVerified, true);
    assert.equal(receipt.queue?.maxConcurrency, 1);
  } else if (receipt.providerBindingsIdentical !== true) {
    // The sole reviewed non-identical transition adds the durable HTTP audit
    // buffer, never a D1 writer, rights flag or other changed existing binding.
    assert.equal(receipt.providerBindingsIdentical, false);
    assert.deepEqual(receipt.addedBindings, ["OPS_HTTP_BUFFER", "COVE_OPS_HTTP_BUFFER_ENABLED"]);
    assert.match(receipt.previousServingOwnerVersion || "", /^[a-f0-9-]{36}$/);
    assert.equal(previousVersion?.id, receipt.previousServingOwnerVersion);
    const before = previousVersion.resources?.bindings;
    assert.ok(Array.isArray(before));
    assert.equal(before.length, receipt.bindingCountPreserved);
    assert.equal(active.bindings.length, receipt.totalBindingCount);
    assert.equal(receipt.totalBindingCount, before.length + 2);
    const ordered = (rows) => [...rows].sort((a, b) => a.name.localeCompare(b.name));
    assert.equal(new Set(active.bindings.map((b) => b.name)).size, active.bindings.length);
    assert.deepEqual(
      ordered(active.bindings.filter((b) => !receipt.addedBindings.includes(b.name))),
      ordered(before),
      "Existing owner binding changed",
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "OPS_HTTP_BUFFER"),
      { name: "OPS_HTTP_BUFFER", type: "queue", queue_name: "cove-ops-http-buffer-v1" },
    );
    assert.deepEqual(
      active.bindings.find((b) => b.name === "COVE_OPS_HTTP_BUFFER_ENABLED"),
      { name: "COVE_OPS_HTTP_BUFFER_ENABLED", type: "plain_text", text: "1" },
    );
    const queue = receipt.queue;
    assert.equal(queue?.name, "cove-ops-http-buffer-v1");
    assert.equal(queue.consumer, manifest.owner.script);
    assert.equal(queue.deadLetterQueue, "cove-ops-http-buffer-v1-dlq");
    assert.equal(queue.maxConcurrency, 1);
    assert.equal(queue.batchSize, 30);
    assert.equal(queue.maxWaitTimeMs, 5000);
    assert.equal(queue.maxRetries, 3);
    assert.equal(queue.retryDelaySeconds, 10);
    assert.equal(queue.hostedDuplicateAndRetryVerified, true);
    assert.equal(queue.liveDeliveryVerified, true);
  }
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
