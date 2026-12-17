import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
const bundle = await build({
  entryPoints: ["src/storefront-strangler/public-domain-edition.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const { persuasionUS: p, publicDomainEdition: decide } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const scope = { productId: p.productId, territory: "US", format: "ebook", channel: "retail" };
const edition = {
  ...p,
  licenseType: "public-domain",
  contractId: null,
  contractVersionId: null,
  sourceApproved: 1,
};
const facts = {
  edition,
  artifactSha256: p.sourceSha256,
  canonicalAllowed: true,
  outstandingHold: false,
};
test("English US text is eligible without a contract, only for the reviewed distribution", () => {
  assert.equal(decide(scope, facts), p);
  assert.notEqual(p.distributionSha256, p.sourceSha256);
});
test("no inheritance across editions, translations, formats, contracts, grants or regions", () => {
  for (const change of [
    { territory: "CA" },
    { format: "audiobook" },
    { channel: "library" },
    { productId: "other" },
  ])
    assert.equal(decide({ ...scope, ...change }, facts), null);
  for (const change of [
    { language: "es" },
    { editionId: "es" },
    { sourceId: "pg_au" },
    { sourceItemId: "106" },
    { contractId: "publisher" },
    { contractVersionId: "aggregator" },
    { grantId: "new" },
    { licenseType: "licensed" },
    { sourceApproved: 0 },
    { evidenceId: null },
  ])
    assert.equal(decide(scope, { ...facts, edition: { ...edition, ...change } }), null);
});
test("missing evidence, stale bytes, denial and withdrawals fail closed", () => {
  for (const change of [
    { edition: null },
    { artifactSha256: "0".repeat(64) },
    { canonicalAllowed: false },
    { outstandingHold: true },
  ])
    assert.equal(decide(scope, { ...facts, ...change }), null);
});

test("release requires exact public-domain delivery and an enabled offer", async () => {
  const { assessProductionReadiness } = await import("./verify-final-production.mjs");
  const offer = {
    ...p,
    scopeEnforced: true,
    assetVerified: true,
    currency: "USD",
    amountMinor: 99,
  };
  const check = (overrides, enabled = true) =>
    assessProductionReadiness({
      schema: "cove.production-release-readiness.v1",
      observedAtMs: Date.now(),
      ownerEnabled: true,
      physicalOwnerEnrolled: true,
      classifiedProducts: 82247,
      scheduledWork: { healthy: true },
      positiveAuthorityReady: false,
      independentlyAuthorizedScopes: 0,
      publicDomainEdition: p,
      commerce: {
        enabled,
        liveConfigured: true,
        activePublicDomainOffer: { ...offer, ...overrides },
      },
    }).passed;
  assert.equal(check({}), true);
  assert.equal(check({}, false), false);
  for (const mutation of [
    { amountMinor: 201 },
    { language: "es" },
    { territory: "CA" },
    { distributionSha256: p.sourceSha256 },
    { scopeEnforced: false },
    { assetVerified: false },
  ])
    assert.equal(check(mutation), false);
});
