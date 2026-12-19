import assert from "node:assert/strict";
import { test } from "node:test";
import { updateQuarantinedOwner } from "./update-quarantined-owner.mjs";
import { releaseDeployment } from "./release-deployment.mjs";

test("owner-only refresh preserves opaque bindings and proves rollback without controller or schedules", async () => {
  const m = releaseDeployment,
    owner = m.owner.script,
    calls = [];
  let active = m.owner.version,
    uploads = 0;
  const bindings = [
    { name: "PRIMARY_DB", type: "d1", database_id: m.primaryD1 },
    { name: "COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED", text: "1" },
    { name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" },
    { name: "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED", text: "1" },
    { name: "SECRET", type: "secret_text" },
  ];
  const gateway = {
    bindings: [
      { name: "BUSINESS_OWNER", service: owner, entrypoint: "CoveBusinessEntrypoint" },
      { name: "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED", text: "1" },
    ],
  };
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    if (method === "GET" && path.endsWith("/deployments"))
      return { deployments: [{ versions: [{ version_id: active, percentage: 100 }] }] };
    if (method === "GET") return path.includes("/" + owner + "/") ? { bindings } : gateway;
    assert.ok(path.includes("/" + owner + "/"));
    if (path.endsWith("/versions")) {
      assert.deepEqual(
        body.bindings,
        bindings.map((x) => ({ name: x.name, type: "inherit", version_id: m.owner.version })),
      );
      assert.equal(body.modules.length, 1);
      assert.equal(body.main_module, "owner.mjs");
      return { id: "candidate-" + ++uploads };
    }
    assert.ok(path.endsWith("/deployments"));
    active = body.versions[0].version_id;
    return {};
  };
  const inspect = async () => ({
    quarantine: true,
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    independentlyAuthorizedScopes: 0,
  });
  const r = await updateQuarantinedOwner({
    request,
    inspect,
    manifest: m,
    sha: "a".repeat(40),
    module: "reviewed code",
  });
  assert.equal(r.ownerVersion, "candidate-1");
  assert.equal(r.rollbackOwnerVersion, "candidate-2");
  assert.equal(r.providerRollbackVerified, true);
  assert.equal(active, "candidate-1");
  assert.equal(calls.filter((x) => x.method === "POST").length, 5);
  assert.ok(calls.every((x) => !x.path.includes("/schedules") && !x.path.includes("/subdomain")));
});

test("readiness failure restores the previously serving safe owner and returns no success receipt", async () => {
  const m = releaseDeployment;
  let active = m.owner.version,
    uploads = 0;
  const bindings = [
    { name: "PRIMARY_DB", type: "d1", database_id: m.primaryD1 },
    ...[
      "COVE_PRODUCTION_PERSISTENCE_OWNER_ENABLED",
      "COVE_RIGHTS_OWNER_ENABLED",
      "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED",
    ].map((name) => ({ name, text: "1" })),
  ];
  const gateway = {
    bindings: [
      { name: "BUSINESS_OWNER", service: m.owner.script, entrypoint: "CoveBusinessEntrypoint" },
      { name: "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED", text: "1" },
    ],
  };
  const request = async (method, path, body) => {
    if (path.endsWith("/deployments")) {
      if (method === "POST") active = body.versions[0].version_id;
      return { deployments: [{ versions: [{ version_id: active, percentage: 100 }] }] };
    }
    if (method === "POST") return { id: "candidate-" + ++uploads };
    return path.includes("/" + m.owner.script + "/") ? { bindings } : gateway;
  };
  const inspect = async () => ({
    quarantine: active === m.owner.version,
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    independentlyAuthorizedScopes: 0,
  });
  await assert.rejects(
    updateQuarantinedOwner({
      request,
      inspect,
      manifest: m,
      sha: "b".repeat(40),
      module: "reviewed code",
    }),
  );
  assert.equal(active, m.owner.version);
});

import { reconcileOwner } from "./update-quarantined-owner-manifest.mjs";
import { createHash } from "node:crypto";

test("reconcile verified active build only, retaining historical and rollback evidence", async () => {
  // This updater reconciles quarantined-owner maintenance builds only; a
  // positive owner release is recorded by its own protected release.
  const m = structuredClone(releaseDeployment);
  delete m.positiveOwnerRelease;
  const
    id = "aaaa0000-0000-4000-8000-000000000012",
    sha = "a".repeat(40);
  const receipt = {
    ownerVersion: id,
    sourceSha: sha,
    moduleSha256: createHash("sha256").update("fixture").digest("hex"),
  };
  const old = {
    id: m.owner.version,
    main_module: "owner.mjs",
    bindings: [{ name: "COVE_RIGHTS_OWNER_ENABLED", text: "1" }],
  };
  const next = {
    ...old,
    id,
    modules: [{ name: "owner.mjs", content_base64: Buffer.from("fixture").toString("base64") }],
  };
  const proof = {
    id,
    annotations: { "workers/commit_sha": sha },
    resources: {
      script: {
        etag: "b".repeat(64),
        named_handlers: [{ name: "CoveStorefrontReadEntrypoint", handlers: ["fetch"] }],
      },
    },
  };
  const run = (fault) =>
    reconcileOwner({
      manifest: m,
      receipt,
      request: async (method, path) => {
        assert.equal(method, "GET");
        if (path.endsWith("/deployments")) {
          const actual = path.includes(m.owner.script)
            ? id
            : path.includes(m.gateway.script)
              ? m.gateway.version
              : m.readOnly.version;
          return {
            deployments: [
              { versions: [{ version_id: actual, percentage: fault === "traffic" ? 99 : 100 }] },
            ],
          };
        }
        if (path.endsWith("/subdomain"))
          return { enabled: false, previews_enabled: fault === "preview" };
        if (path.endsWith(m.owner.version)) return old;
        if (path.endsWith("?include=modules"))
          return fault === "bytes"
            ? { ...next, modules: [{ name: "owner.mjs", content_base64: "YQ==" }] }
            : fault === "bindings"
              ? { ...next, bindings: [] }
              : next;
        return fault === "sha" ? { ...proof, annotations: {} } : proof;
      },
    });
  const updated = await run();
  assert.equal(updated.owner.version, id);
  assert.equal(updated.ownerMaintenanceRefresh.previousServingOwnerVersion, m.owner.version);
  assert.deepEqual(updated.rollback, m.rollback);
  assert.deepEqual(updated.runtimeRefresh, m.runtimeRefresh);
  for (const fault of ["traffic", "preview", "bytes", "bindings", "sha"])
    await assert.rejects(run(fault));
});
