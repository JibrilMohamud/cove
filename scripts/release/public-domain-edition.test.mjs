import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
const bundle = await build({
  entryPoints: ["src/storefront-strangler/public-domain-edition.ts"],
  bundle: true,
  format: "esm",
  write: false,
});
const { publicDomainEdition: decide } = await import(
  "data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64")
);
const sha = "c2944825e550ed06052bfba620f7efc43a449a81d0f248220951ec96e048aef7";
const scope = {
  productId: "prd_gutenberg_1342",
  territory: "AU",
  format: "ebook",
  channel: "retail",
};
const edition = {
  editionId: "ed_gutenberg_1342",
  sourceId: "pg_au",
  sourceItemId: "pgau_1342",
  grantId: "right_gutenberg_au_1342",
  evidenceId: "gre_pgau_au_1342",
  territory: "AU",
  language: "en",
  licenseType: "public-domain",
  contractId: null,
  contractVersionId: null,
  sourceApproved: 1,
};
const facts = { edition, artifactSha256: sha, canonicalAllowed: true, outstandingHold: false };

test("any canonical public-domain edition is eligible in its evidenced territory, no signature", () => {
  const d = decide(scope, facts);
  assert.deepEqual(d, {
    basis: "public-domain",
    productId: scope.productId,
    editionId: edition.editionId,
    sourceId: "pg_au",
    sourceItemId: "pgau_1342",
    grantId: edition.grantId,
    evidenceId: edition.evidenceId,
    territory: "AU",
    language: "en",
    format: "ebook",
    channel: "retail",
    distributionSha256: sha,
  });
  for (const channel of ["subscription", "library"])
    assert.equal(decide({ ...scope, channel }, facts)?.channel, channel);
  for (const language of ["fr", "pt-BR", "grc"])
    assert.equal(
      decide(scope, { ...facts, edition: { ...edition, language } })?.language,
      language,
    );
});

test("territory scoping: evidence for one territory never covers another", () => {
  assert.equal(decide({ ...scope, territory: "US" }, facts), null);
  assert.equal(decide(scope, { ...facts, edition: { ...edition, territory: "US" } }), null);
});

test("recordings, licensed or contracted editions and unknown sources are not public-domain", () => {
  assert.equal(decide({ ...scope, format: "audiobook" }, facts), null);
  for (const change of [
    { licenseType: "licensed" },
    { contractId: "publisher" },
    { contractVersionId: "aggregator" },
    { sourceApproved: 0 },
    { sourceId: "publisher_feed" },
    { language: "" },
    { evidenceId: null },
    { grantId: "" },
  ])
    assert.equal(decide(scope, { ...facts, edition: { ...edition, ...change } }), null);
});

test("missing evidence, unpinned bytes, denial and holds fail closed", () => {
  for (const change of [
    { edition: null },
    { artifactSha256: null },
    { artifactSha256: "not-a-digest" },
    { canonicalAllowed: false },
    { outstandingHold: true },
  ])
    assert.equal(decide(scope, { ...facts, ...change }), null);
});

test("release accepts a public-domain basis or a licensed basis; no paid offer is required", async () => {
  const { assessProductionReadiness } = await import("./verify-final-production.mjs");
  const base = {
    schema: "cove.production-release-readiness.v1",
    observedAtMs: Date.now(),
    ownerEnabled: true,
    physicalOwnerEnrolled: true,
    classifiedProducts: 82247,
    scheduledWork: { healthy: true },
    positiveAuthorityReady: true,
    independentlyAuthorizedScopes: 0,
    publicDomain: {
      generation: 7,
      scopes: 240000,
      sample: decide(scope, facts),
      sampleAllowed: true,
    },
    commerce: { enabled: true, liveConfigured: true },
  };
  const check = (x) => assessProductionReadiness({ ...base, ...x });
  assert.equal(check({}).passed, true);
  // Licensed-only (future publisher/aggregator) basis also qualifies.
  assert.equal(check({ publicDomain: null, independentlyAuthorizedScopes: 3 }).passed, true);
  assert.deepEqual(check({ publicDomain: null }).problems, [
    "no_current_legal_basis_for_distribution",
  ]);
  for (const publicDomain of [
    { ...base.publicDomain, scopes: 0 },
    { ...base.publicDomain, sampleAllowed: false },
    { ...base.publicDomain, sample: null },
    { ...base.publicDomain, sample: { ...base.publicDomain.sample, basis: "licensed" } },
    { ...base.publicDomain, sample: { ...base.publicDomain.sample, format: "audiobook" } },
  ])
    assert.equal(check({ publicDomain }).passed, false);
  assert.deepEqual(check({ positiveAuthorityReady: false }).problems, [
    "positive_authority_not_serving",
  ]);
  assert.ok(
    check({ commerce: { enabled: false, liveConfigured: true } }).problems.includes(
      "production_commerce_routes_not_enrolled",
    ),
  );
});
