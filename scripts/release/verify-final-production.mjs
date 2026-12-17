import assert from "node:assert/strict";
import { releaseDeployment as manifest } from "./release-deployment.mjs";
import { CRONS, assertSafePair } from "./production-owner-cutover.mjs";
import { inspectWorkerPreviewIsolation } from "./active-writer-bindings.mjs";
import { readActiveWorkerVersions } from "../read-active-worker-versions.mjs";

export function assessProductionReadiness(value, minimumProducts = 82247, now = Date.now()) {
  const problems = [];
  if (
    value?.schema !== "cove.production-release-readiness.v1" ||
    !Number.isSafeInteger(value?.observedAtMs) ||
    value.observedAtMs > now + 5000 ||
    now - value.observedAtMs > 60000
  )
    problems.push("fresh_owner_readiness_unavailable");
  if (value?.ownerEnabled !== true || value?.physicalOwnerEnrolled !== true)
    problems.push("production_owner_not_enrolled");
  if (
    !Number.isSafeInteger(value?.classifiedProducts) ||
    value.classifiedProducts < minimumProducts
  )
    problems.push("catalog_classification_incomplete");
  const edition = value?.publicDomainEdition;
  const offer = value?.commerce?.activePublicDomainOffer;
  // An eligible text alone cannot certify a paid route. Match the exact
  // reviewed retail artifact and the live owner’s enforced scope.
  const verifiedEdition =
    edition?.basis === "public-domain" &&
    edition.productId === "prd_gutenberg_105" &&
    edition.editionId === "ed_gutenberg_105" &&
    edition.language === "en" &&
    edition.territory === "US" &&
    edition.channel === "retail" &&
    edition.format === "ebook" &&
    edition.distributionSha256 ===
      "cf4f9496acf9503d5db8cefb35328990a9327126d3b10d7637c20e686b1dc0c2";
  const publicDomainReady =
    verifiedEdition &&
    offer?.scopeEnforced === true &&
    offer.assetVerified === true &&
    offer.currency === "USD" &&
    Number.isSafeInteger(offer.amountMinor) &&
    offer.amountMinor > 0 &&
    offer.amountMinor <= 200 &&
    [
      "productId",
      "editionId",
      "language",
      "territory",
      "format",
      "channel",
      "distributionSha256",
    ].every((key) => offer[key] === edition[key]);
  if (
    !publicDomainReady &&
    (value?.positiveAuthorityReady !== true || !(value?.independentlyAuthorizedScopes > 0))
  )
    problems.push(
      verifiedEdition
        ? "verified_public_domain_edition_missing_matching_retail_offer"
        : "no_verified_public_domain_edition_or_current_license",
    );
  if (value?.scheduledWork?.healthy !== true)
    problems.push("production_scheduled_reliability_unverified");
  if (value?.commerce?.enabled !== true) problems.push("production_commerce_routes_not_enrolled");
  if (value?.commerce?.liveConfigured !== true)
    problems.push("stripe_live_configuration_incomplete");
  // LIVE transaction/refund evidence is observational only. Release still
  // requires enrolled commerce, LIVE configuration and the exact-head protected
  // Stripe TEST settlement and browser fulfillment/refund/revocation children.
  // Never require an artificial real-money transaction or treat TEST as LIVE.
  return { passed: problems.length === 0, problems, readiness: value };
}

// A normal running cron can briefly be the newest durable receipt. Wait for
// its existing completion instead of turning that timing race into a failed
// campaign. Real failures, missing evidence and persistent pending work deny.
export async function readOwnerReadiness(
  url,
  send = fetch,
  pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  let value;
  for (let attempt = 0; attempt <= 30; attempt++) {
    const r = await send(url, { redirect: "error", signal: AbortSignal.timeout(60000) });
    assert.equal(r.status, 200, "Production owner readiness unavailable");
    value = await r.json();
    const work = value?.scheduledWork,
      minute = Math.floor(Date.now() / 60000);
    const inFlight =
      work?.healthy === false &&
      work?.recentFailures === 0 &&
      Array.isArray(work.latest) &&
      work.latest.length === CRONS.length &&
      work.latest.every((x) => ["complete", "pending"].includes(x.state)) &&
      work.latest.some(
        (x) =>
          x.state === "pending" &&
          Number.isSafeInteger(x.slot) &&
          x.slot <= minute &&
          minute - x.slot <= 5,
      );
    if (!inFlight || attempt === 30) return value;
    await pause(2000);
  }
  return value;
}

export async function verifyFinalProduction(env = process.env, send = fetch) {
  const token = env.COVE_CF_WORKERS_METADATA_READ_TOKEN;
  assert.ok(token?.length >= 20, "Missing read-only Worker metadata credential");
  const contentToken = env.COVE_CF_WORKERS_CONTENT_READ_TOKEN || token;
  const get = async (path) => {
    const r = await send("https://api.cloudflare.com/client/v4" + path, {
      headers: { authorization: "Bearer " + (path.includes("/versions/") ? contentToken : token) },
      redirect: "error",
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw Error("Production metadata GET " + path + " HTTP " + r.status);
    const x = await r.json();
    assert.equal(x.success, true);
    return x.result;
  };
  assert.equal(
    manifest.cutoverVerified,
    true,
    "Reviewed production cutover manifest is incomplete",
  );
  assert.equal(manifest.gateway.primaryBound, false, "Manifest still describes a competing writer");
  const inventoryToken = env.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN;
  assert.ok(
    inventoryToken?.length >= 20 && inventoryToken !== token,
    "Independent account token inventory read credential required",
  );
  const tokens = [];
  let total;
  for (let page = 1; page <= 20; page++) {
    const r = await send(
      "https://api.cloudflare.com/client/v4/accounts/" +
        manifest.accountId +
        "/tokens?per_page=50&page=" +
        page,
      {
        headers: { authorization: "Bearer " + inventoryToken },
        redirect: "error",
        signal: AbortSignal.timeout(20000),
      },
    );
    assert.equal(r.status, 200, "Account token retirement inventory unavailable");
    const body = await r.json();
    assert.equal(body.success, true);
    assert.ok(Array.isArray(body.result));
    tokens.push(...body.result);
    total = body.result_info?.total_count;
    assert.ok(Number.isSafeInteger(total));
    if (tokens.length >= total) break;
  }
  assert.equal(tokens.length, total, "Account token retirement inventory incomplete");
  assert.ok(
    manifest.retiredCredentials.every(
      (name) => !tokens.some((t) => t.name === name && t.status === "active"),
    ),
    "A retired credential is still active at Cloudflare",
  );
  const root = "/accounts/" + manifest.accountId + "/workers/scripts/";
  const observed = {};
  for (const role of ["owner", "gateway", "readOnly"]) {
    const expected = manifest[role],
      base = root + expected.script;
    const versions = await readActiveWorkerVersions(get, base);
    assert.equal(versions.length, 1, "Split production deployment: " + role);
    assert.equal(
      versions[0].versionId,
      expected.version,
      "Production manifest version drift: " + role,
    );
    await inspectWorkerPreviewIsolation(get, base);
    observed[role] = versions[0];
  }
  assertSafePair(observed.owner, observed.gateway);
  const schedules = await Promise.all(
    ["owner", "gateway"].map((role) => get(root + manifest[role].script + "/schedules")),
  );
  assert.deepEqual(schedules[1].schedules, [], "Legacy backend schedules remain active");
  assert.ok(
    CRONS.every((cron) => schedules[0].schedules.some((x) => x.cron === cron)),
    "A production schedule was not transferred",
  );
  assert.ok(
    manifest.rollback?.providerVerified === true,
    "Protected production rollback not verified",
  );
  const rollback = await Promise.all([
    get(root + manifest.owner.script + "/versions/" + manifest.rollback.ownerVersion),
    get(root + manifest.gateway.script + "/versions/" + manifest.rollback.gatewayVersion),
  ]);
  const bindings = (value) => ({ ...value, bindings: value.resources?.bindings || value.bindings });
  assertSafePair(bindings(rollback[0]), bindings(rollback[1]));
  for (const value of [observed.owner, bindings(rollback[0])])
    assert.equal(
      value.bindings.find((x) => x.name === "LEGAL_AUTHORITY")?.namespace_id,
      manifest.legalNamespace,
      "Legal object namespace drift",
    );
  // Metadata endpoints report exact immutable serving versions, never merely
  // the newest uploaded settings. Recheck allocation after all reads.
  for (const role of ["owner", "gateway", "readOnly"]) {
    const d = await get(root + manifest[role].script + "/deployments");
    assert.deepEqual(
      d.deployments[0].versions.map((v) => ({
        version_id: v.version_id,
        percentage: v.percentage,
      })),
      [{ version_id: manifest[role].version, percentage: 100 }],
    );
  }
  assert.ok(
    /^https:\/\/cove-production-owner-verifier\.[a-z0-9-]+\.workers\.dev\/readiness$/.test(
      manifest.readinessUrl || "",
    ),
    "Unreviewed production readiness URL",
  );
  const readiness = await readOwnerReadiness(manifest.readinessUrl, send);
  return {
    deploymentVerified: true,
    manifest,
    assessment: assessProductionReadiness(readiness, manifest.minimumCatalogProducts),
  };
}
