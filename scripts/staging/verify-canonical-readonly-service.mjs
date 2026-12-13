import assert from "node:assert/strict";
import {
  assertReviewedServingOwner,
  retainedOwnerDirectory,
  splitOwnerBuildMessage,
} from "../release/owner-first-paint-artifacts.mjs";
import { readActiveWorkerVersions } from "../read-active-worker-versions.mjs";
import { releaseDeployment } from "../release/release-deployment.mjs";
const account = "d26430caa63ec55f6612e32f36aca5e9";
const token = process.env.CLOUDFLARE_API_TOKEN;
const inventoryToken = process.env.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN || token;
assert.ok(token, "Cloudflare credential required");
if (process.argv.includes("--require-distinct-inventory"))
  assert.ok(
    inventoryToken && inventoryToken !== token,
    "Distinct token inventory principal required",
  );
async function get(path) {
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/` + path, {
    headers: { authorization: "Bearer " + (path.startsWith("tokens/") ? inventoryToken : token) },
    signal: AbortSignal.timeout(30_000),
  });
  const data = await response.json();
  assert.ok(response.ok && data.success, "Read-only service audit failed: " + path);
  return data.result;
}
const base = "workers/scripts/cove-canonical-d1-readonly";
const versions = await readActiveWorkerVersions(get, base);
assert.equal(versions.length, 1);
const settings = versions[0];
if (process.argv.includes("--require-reviewed-owner"))
  assert.equal(
    settings.versionId,
    releaseDeployment.readOnly.version,
    "Reviewed read service drift",
  );
assert.ok(!settings.bindings.some((b) => b.type === "d1"), "Read service cannot have native D1");
assert.deepEqual(settings.bindings.map((b) => b.name).sort(), [
  "D1_READ_API_TOKEN",
  "D1_READ_TOKEN_ID",
]);
assert.equal(settings.bindings.find((b) => b.name === "D1_READ_API_TOKEN").type, "secret_text");
const tokenId = settings.bindings.find((b) => b.name === "D1_READ_TOKEN_ID").text;
const credential = await get("tokens/" + tokenId);
assert.equal(credential.status, "active");
assert.equal(credential.policies.length, 1);
assert.equal(credential.policies[0].effect, "allow");
assert.deepEqual(
  credential.policies[0].permission_groups.map((p) => p.id),
  ["192192df92ee43ac90f2aeeffce67e35"],
);
assert.deepEqual(credential.policies[0].resources, {
  ["com.cloudflare.api.account." + account]: "*",
});
const subdomain = await get(base + "/subdomain");
assert.equal(subdomain.enabled, false);
assert.equal(subdomain.previews_enabled, false);
const domains = await get("workers/domains");
assert.ok(!domains.some((d) => d.service === "cove-canonical-d1-readonly"));
const deploy = await get(base + "/deployments");
assert.equal(deploy.deployments[0].versions.length, 1);
assert.equal(deploy.deployments[0].versions[0].percentage, 100);
console.log(
  "PASS: private canonical read service, no native D1, exact provider D1 Read policy, one version at 100%",
);
async function verifyFirstPaintOwner() {
  const owner = await readActiveWorkerVersions(
    get,
    "workers/scripts/cove-legal-authority-production",
  );
  assert.equal(owner.length, 1);
  assert.equal(owner[0].percentage, 100);
  assert.ok(
    owner[0].bindings.some(
      (b) => b.name === "COVE_PRODUCTION_STOREFRONT_READ_ENABLED" && b.text === "1",
    ),
  );
  assert.ok(
    owner[0].bindings.some(
      (b) => b.name === "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT" && b.text === "fetch-v2",
    ),
    "Private fetch owner must be independently deployed before staging",
  );
  if (process.argv.includes("--require-reviewed-owner")) {
    const version = await get(
      "workers/scripts/cove-legal-authority-production/versions/" + owner[0].versionId,
    );
    const receipt = releaseDeployment.ownerMaintenanceRefresh;
    const previous =
      receipt?.providerBindingsIdentical === false
        ? await get(
            "workers/scripts/cove-legal-authority-production/versions/" +
              receipt.previousServingOwnerVersion,
          )
        : undefined;
    assertReviewedServingOwner(owner[0], version, releaseDeployment, previous);
    console.log("PASS: currently serving reviewed owner version, provider identity and entrypoint");
  }
  if (process.argv.includes("--require-split-owner")) {
    const version = await get(
      "workers/scripts/cove-legal-authority-production/versions/" + owner[0].versionId,
    );
    const expected = splitOwnerBuildMessage(retainedOwnerDirectory());
    assert.equal(
      version.annotations?.["workers/message"],
      expected,
      "Exact split owner build required",
    );
    console.log("PASS: active owner matches both reviewed immutable first-paint module digests");
  }
  const primary = owner[0].bindings.filter(
    (b) => b.type === "d1" && (b.id || b.database_id) === "4bd657ac-8789-403e-a28c-93aba8d0a989",
  );
  assert.equal(primary.length, 1);
  assert.equal(primary[0].name, "PRIMARY_DB");
  assert.ok(!domains.some((d) => d.service === "cove-legal-authority-production"));
  const ingress = await get("workers/scripts/cove-legal-authority-production/subdomain");
  assert.equal(ingress.enabled, false);
  assert.equal(ingress.previews_enabled, false);
  const limiter = owner[0].bindings.find((b) => b.name === "COVE_STOREFRONT_READ_LIMITER");
  assert.equal(limiter?.type, "ratelimit");
  assert.equal(limiter.namespace_id, "991731904");
  assert.equal(limiter.simple.limit, 180);
  assert.equal(limiter.simple.period, 60);
}
if (process.argv.includes("--owner-first-paint")) await verifyFirstPaintOwner();
if (process.argv.includes("--ssr")) {
  const active = await readActiveWorkerVersions(get, "workers/scripts/cove-storefront-ssr-staging");
  assert.equal(active.length, 1);
  const ssr = active[0];
  assert.ok(!ssr.bindings.some((b) => b.type === "d1"), "SSR must not retain native D1");
  assert.ok(
    ssr.bindings.some(
      (b) =>
        b.name === "COVE_CANONICAL_READONLY" &&
        b.type === "service" &&
        b.service === "cove-canonical-d1-readonly",
    ),
  );
  assert.ok(ssr.bindings.some((b) => b.name === "COVE_CANONICAL_READONLY_RPC" && b.text === "1"));
  assert.ok(ssr.bindings.some((b) => b.name === "COVE_SSR_STAGING" && b.text === "1"));
  const firstPaint = ssr.bindings.find((b) => b.name === "COVE_FIRST_PAINT_OWNER");
  if (ssr.bindings.some((b) => b.name === "COVE_OWNER_FIRST_PAINT_RPC" && b.text === "1")) {
    assert.equal(firstPaint?.type, "service");
    assert.equal(firstPaint.service, "cove-legal-authority-production");
    assert.equal(firstPaint.entrypoint, "CoveStorefrontReadEntrypoint");
    await verifyFirstPaintOwner();
  } else assert.equal(firstPaint, undefined, "No unenrolled owner transport");
  console.log(
    "PASS: SSR binding has provider-enforced read-only capability and retains staging authentication",
  );
}

if (process.argv.includes("--sounds")) {
  // Inspect active immutable versions; /settings alone can describe an
  // unserved upload and hide a mixed 50/50 production-D1 deployment.
  const soundsBase = "workers/scripts/cove-sounds-publication";
  const active = await readActiveWorkerVersions(get, soundsBase);
  assert.equal(active.length, 1, "Sounds may only serve one pinned private version");
  const sound = active[0];
  assert.equal(sound.percentage, 100);
  assert.ok(!sound.bindings.some((b) => b.type === "d1"), "Sounds must not retain native D1");
  assert.ok(
    sound.bindings.some(
      (b) =>
        b.name === "COVE_CANONICAL_READONLY" &&
        b.type === "service" &&
        b.service === "cove-canonical-d1-readonly",
    ),
    "Sounds must use the provider D1 Read service",
  );
  assert.ok(
    sound.bindings.some((b) => b.name === "COVE_CANONICAL_READONLY_RPC" && b.text === "1"),
    "Sounds read-only mode must be enabled",
  );
  assert.ok(
    sound.bindings.some((b) => b.name === "COVE_SOUNDS_PUBLICATION_ENABLED" && b.text === "1"),
    "Hourly Sounds publication must remain enabled after successful deployment",
  );
  const ingress = await get(soundsBase + "/subdomain");
  assert.equal(ingress.enabled, false);
  assert.equal(ingress.previews_enabled, false);
  assert.ok(!domains.some((d) => d.service === "cove-sounds-publication"));
  console.log(
    "PASS: active private Sounds publisher has zero native D1; one provider D1 Read RPC, publication enabled and no public ingress",
  );
}
