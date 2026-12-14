import { reconcileOwner, persistReviewedDeployment } from "./update-quarantined-owner-manifest.mjs";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { releaseDeployment } from "./release-deployment.mjs";
import { assertSafePair, OWNER } from "./production-owner-cutover.mjs";
import { codeModule } from "./production-owner-secret-transfer.mjs";

// A reviewed owner-only code refresh. Every binding is inherited from the
// immutable serving version; no controller, secret, schedule or gateway edit.
export async function updateQuarantinedOwner({ request, inspect, manifest, sha, module }) {
  assert.equal(manifest.cutoverVerified, true);
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.equal(manifest.owner.script, OWNER);
  const root = "/accounts/" + manifest.accountId;
  const active = async () => {
    const value = await request("GET", root + "/workers/scripts/" + OWNER + "/deployments");
    const allocations = value.deployments[0].versions;
    assert.equal(allocations.length, 1);
    assert.equal(allocations[0].percentage, 100);
    return allocations[0].version_id;
  };
  const getVersion = (script, id) =>
    request("GET", root + "/workers/workers/" + script + "/versions/" + id);
  const old = await active();
  assert.equal(old, manifest.owner.version, "Owner drift before refresh");
  const original = await getVersion(OWNER, old);
  const gateway = await getVersion(manifest.gateway.script, manifest.gateway.version);
  assertSafePair(original, gateway);
  assert.equal(
    original.bindings.find((x) => x.name === "COVE_PRODUCTION_QUARANTINE_OWNER_ENABLED")?.text,
    "1",
  );
  assert.ok(!original.bindings.some((x) => x.name.startsWith("COVE_RELEASE_CONTROL_")));
  const settings = Object.fromEntries(
    [
      "compatibility_date",
      "compatibility_flags",
      "limits",
      "placement",
      "usage_model",
      "cache_options",
    ]
      .filter((k) => original[k] !== undefined)
      .map((k) => [k, original[k]]),
  );
  const body = {
    ...settings,
    main_module: "owner.mjs",
    bindings: original.bindings.map((x) => ({ name: x.name, type: "inherit", version_id: old })),
    modules: [codeModule("owner.mjs", module)],
    annotations: {
      "workers/commit_sha": sha,
      "workers/message": "Reviewed quarantined owner reliability refresh " + sha,
    },
  };
  const before = await inspect();
  const check = (x) => {
    assert.equal(x.quarantine, true);
    assert.equal(x.classifiedProducts, before.classifiedProducts);
    assert.equal(x.independentlyAuthorizedScopes, 0);
    assert.equal(x.ownerEnabled, true);
    assert.equal(x.physicalOwnerEnrolled, true);
  };
  check(before);
  assert.ok(before.classifiedProducts >= manifest.minimumCatalogProducts);
  const candidates = [];
  for (let i = 0; i < 2; i++) {
    const value = await request("POST", root + "/workers/workers/" + OWNER + "/versions", body);
    const candidate = await getVersion(OWNER, value.id);
    assertSafePair(candidate, gateway);
    assert.deepEqual(
      candidate.bindings.map((x) => x.name).sort(),
      original.bindings.map((x) => x.name).sort(),
    );
    // Names alone cannot detect a binding silently pointing at a different
    // database or a disabled workload after inheritance. Compare non-secret
    // routing properties to the actual serving version before any traffic.
    for (const originalBinding of original.bindings) {
      const inherited = candidate.bindings.find((x) => x.name === originalBinding.name);
      assert.equal(
        inherited.type,
        originalBinding.type,
        "Binding type drift: " + originalBinding.name,
      );
      if (
        originalBinding.type === "d1" ||
        originalBinding.type === "service" ||
        originalBinding.type === "queue" ||
        originalBinding.type === "r2_bucket" ||
        originalBinding.type === "durable_object_namespace" ||
        /^COVE_.+_ENABLED$/.test(originalBinding.name)
      ) {
        for (const key of [
          "database_id",
          "id",
          "service",
          "entrypoint",
          "queue_name",
          "bucket_name",
          "namespace_id",
          "class_name",
          "script_name",
          "text",
        ]) {
          assert.equal(
            inherited[key],
            originalBinding[key],
            "Routing drift: " + originalBinding.name + "." + key,
          );
        }
      }
    }
    assert.ok(value.id && value.id !== old && !candidates.includes(value.id));
    candidates.push(value.id);
  }
  let current = old;
  const activate = async (id) => {
    assert.equal(await active(), current, "Owner drift during refresh");
    try {
      await request("POST", root + "/workers/scripts/" + OWNER + "/deployments", {
        strategy: "percentage",
        versions: [{ version_id: id, percentage: 100 }],
        annotations: { "workers/message": "Quarantined owner reliability " + sha },
      });
    } catch (error) {
      // A lost acknowledgement does not prove the provider rejected activation.
      if ((await active()) !== id) throw error;
    }
    assert.equal(await active(), id);
    current = id;
    check(await inspect());
  };
  // Two identical, reviewed code versions form the safe rollback pair.
  try {
    await activate(candidates[0]);
    await activate(candidates[1]);
    await activate(candidates[0]);
  } catch (error) {
    // Recovery never restores the former direct-bound gateway or changes
    // credentials/schedules. Preserve only the previously serving safe owner.
    if (current !== old) {
      assert.equal(await active(), current, "Owner drift blocks automatic recovery");
      await request("POST", root + "/workers/scripts/" + OWNER + "/deployments", {
        strategy: "percentage",
        versions: [{ version_id: old, percentage: 100 }],
        annotations: { "workers/message": "Restore safe quarantined owner after failed refresh" },
      });
      assert.equal(await active(), old);
      check(await inspect());
    }
    throw error;
  }
  return {
    schema: "cove.quarantined-owner-refresh.v1",
    sourceSha: sha,
    ownerVersion: candidates[0],
    rollbackOwnerVersion: candidates[1],
    gatewayVersion: manifest.gateway.version,
    rollbackGatewayVersion: manifest.rollback.gatewayVersion,
    providerRollbackVerified: true,
    moduleSha256: createHash("sha256").update(module).digest("hex"),
    observedAt: new Date().toISOString(),
    classifiedProducts: before.classifiedProducts,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , credentialFile, receiptFile, reviewedSha] = process.argv;
  assert.ok(credentialFile && receiptFile, "Credential and private receipt paths required");
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  assert.equal(sha, reviewedSha, "Only exact reviewed source may execute");
  assert.equal(
    execFileSync("git", ["diff", "HEAD", "--name-only"], { encoding: "utf8" }).trim(),
    "",
    "Uncommitted tracked source changes",
  );
  const token = JSON.parse(readFileSync(credentialFile, "utf8")).value;
  const request = async (method, path, body) => {
    const r = await fetch("https://api.cloudflare.com/client/v4" + path, {
      method,
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(90000),
    });
    if (!r.ok) throw Error("Owner refresh provider HTTP " + r.status);
    const x = await r.json();
    assert.equal(x.success, true);
    return x.result;
  };
  const inspect = async () => {
    const r = await fetch(releaseDeployment.readinessUrl, {
      redirect: "error",
      signal: AbortSignal.timeout(60000),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const module = readFileSync(".output/production-consolidation/owner.mjs", "utf8");
  const receipt = await updateQuarantinedOwner({
    request,
    inspect,
    manifest: releaseDeployment,
    sha,
    module,
  });
  writeFileSync(receiptFile, JSON.stringify(receipt, null, 2) + "\n", { mode: 0o600 });
  const after = await reconcileOwner({ request, manifest: releaseDeployment, receipt });
  persistReviewedDeployment(releaseDeployment, after);
  console.log(JSON.stringify(receipt));
}
