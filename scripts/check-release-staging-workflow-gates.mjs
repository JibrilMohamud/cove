import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const requirements = [
  {
    file: ".github/workflows/fast-storefront-real-catalog-acceptance.yml",
    names: ["protected-real-catalog-acceptance:"],
    protections: [
      "cove-exclusive-real-primary-cold-acceptance",
      'COVE_REAL_ACCEPTANCE_V2: "1"',
      "strangler-real-catalog-acceptance.mjs",
      "real-data-parity-",
      // Visual parity is measured against live production with the shelf
      // aligned; the contract test pins that reference and its availability.
      "real-catalog-live-reference.test.mjs",
      "real-catalog-preview-runtime.test.mjs",
    ],
  },
  {
    file: ".github/workflows/cove-commerce-private-qa-deploy.yml",
    names: ["private-commerce:", "authenticated-commerce:"],
    protections: [
      "wrangler.commerce-qa.stage.toml",
      "COVE_QA_BUYER_EMAIL",
      "COVE_QA_OUTSIDER_EMAIL",
      "check-commerce-private-qa-stage.mjs",
    ],
  },
  {
    file: ".github/workflows/continuous-publication-qa.yml",
    names: ["private-qa:"],
    protections: [
      "deploy-continuous-publication-qa.mjs",
      "verify-continuous-publication-qa.mjs",
      "cove-continuous-publication-qa",
    ],
  },
  {
    file: ".github/workflows/strangler-hosted-capacity-evaluation.yml",
    names: ["protected-staging-only:"],
    protections: [
      "check-strangler-data-plane-preflight.mjs",
      "cove-exclusive-real-primary-cold-acceptance",
      "assert-strangler-capacity-evidence.mjs",
    ],
  },
];
for (const { file, names, protections } of requirements) {
  const data = readFileSync(file, "utf8");
  if (file === ".github/workflows/fast-storefront-real-catalog-acceptance.yml") {
    // Source merges cannot launch primary-D1-backed QA with privileged tokens.
    // This campaign needs environment approval and an exact approved main SHA.
    assert.doesNotMatch(data, /\n  push:\n/, file + " must be manual-only");
    assert.match(data, /environment: cove-production-release-audit/);
    assert.match(data, /inputs\.reviewed_main_sha == github\.sha/);
    assert.match(data, /inputs\.confirm_real_catalog_readonly == true/);
    // Never return to a retired reference: the deleted Vercel origin or the
    // frozen pre-redesign golden screenshots.
    assert.doesNotMatch(data, /cove-puce-theta|ci\/approved-real-catalog-visual/);
    assert.match(data, /github\.event_name == 'workflow_dispatch'/);
  } else if (file === ".github/workflows/continuous-publication-qa.yml") {
    // Publication QA deploys isolated Workers; require reviewed main,
    // protected environment and explicit manual approval before credential use.
    assert.doesNotMatch(data, /\n  push:\n/, "QA Worker deployment must be manual-only");
    assert.match(data, /environment: cove-production-release-audit/);
    assert.match(data, /inputs\.confirm_protected_cloudflare_action == true/);
    assert.match(data, /inputs\.reviewed_main_sha == github\.sha/);
    assert.match(data, /github\.event_name == 'workflow_dispatch'/);
  } else if (file === ".github/workflows/cove-commerce-private-qa-deploy.yml") {
    assert.doesNotMatch(data, /\n  push:\n/, file + " must not run QA D1 migrations on merge");
    assert.equal((data.match(/environment: cove-production-release-audit/g) || []).length, 2);
    assert.equal((data.match(/inputs\.reviewed_main_sha == github\.sha/g) || []).length, 2);
    assert.equal(
      (data.match(/inputs\.confirm_protected_cloudflare_action == true/g) || []).length,
      2,
    );
    assert.equal((data.match(/github\.event_name == 'workflow_dispatch'/g) || []).length, 2);
  } else {
    assert.match(data, /push:\n    branches: \[main\]/, file + " needs reviewed-main trigger");
  }
  assert.match(data, /workflow_dispatch:/, file + " needs explicit rerun option");
  assert.match(data, /github.ref == 'refs\/heads\/main'/, file + " must be main-only");
  assert.ok(
    !data.includes("github.event.pull_request.head.ref =="),
    file + " must not grant external PR code access to protected credentials",
  );
  assert.match(data, /cancel-in-progress: false/, file + " must not cancel cleanup");
  for (const name of names) assert.ok(data.includes(name), file + " missing job " + name);
  for (const guard of protections)
    assert.ok(data.includes(guard), file + " missing isolation guard " + guard);
}
// Both protected campaigns must have the EXACT same lock, rather than
// independent locks that allow competing cold requests on canonical D1.
for (const file of [
  ".github/workflows/fast-storefront-real-catalog-acceptance.yml",
  ".github/workflows/strangler-hosted-capacity-evaluation.yml",
]) {
  const body = readFileSync(file, "utf8");
  {
    // PR-only static CI has its own namespace; live/dispatch must use the
    // exact canonical cold-acceptance lock across both workflows.
    assert.ok(body.includes("github.event_name == 'pull_request'"));
    const prefix = file.includes("fast-storefront-real-catalog")
      ? "cove-real-catalog"
      : "cove-strangler";
    assert.ok(body.includes(`format('${prefix}-pr-{0}', github.event.pull_request.number)`));
    assert.ok(body.includes("|| 'cove-exclusive-real-primary-cold-acceptance' }}"));
  }
}
// A single legacy single-pending member can replace waiting protected jobs,
// even when those jobs themselves use the expanded queue. Check every member.
for (const name of readdirSync(".github/workflows")) {
  if (!name.endsWith(".yml")) continue;
  const body = readFileSync(".github/workflows/" + name, "utf8");
  for (const match of body.matchAll(
    /^(\s*)group: .*cove-exclusive-real-primary-cold-acceptance.*$/gm,
  )) {
    const remainder = body.slice(match.index + match[0].length);
    assert.match(
      remainder,
      new RegExp("^\\n" + match[1] + "queue: max\\n" + match[1] + "cancel-in-progress: false"),
      name + " must preserve queued protected campaigns and cleanup",
    );
  }
}
const capacity = readFileSync("scripts/staging/check-strangler-live-capacity.mjs", "utf8");
const evidence = readFileSync("scripts/staging/assert-strangler-capacity-evidence.mjs", "utf8");
assert.ok(capacity.includes("const strictMaximumMs = 1500;"));
assert.ok(capacity.includes("const p95MaximumMs = 600;"));
assert.ok(capacity.includes("const p99MaximumMs = 800;"));
assert.ok(capacity.includes("rate === 100 ? 20 : 10"));
assert.ok(capacity.includes("p99Ms < p99MaximumMs"));
assert.ok(capacity.includes('name === "100-rps-20s"'));
assert.ok(evidence.includes('"100-rps-20s"'));
assert.ok(evidence.includes("item.p95Ms < 600"));
assert.ok(evidence.includes("item.p99Ms < 800"));
assert.ok(evidence.includes("item.maxMs < 1500"));
assert.ok(evidence.includes('item.name !== "100-rps-20s"'));
const realCatalogScript = readFileSync(
  "scripts/performance/strangler-real-catalog-acceptance.mjs",
  "utf8",
);
// The preview Worker config is derived by one shared pure module so the
// offline runtime test exercises exactly what the protected job deploys.
const realCatalogConfig = readFileSync(
  "scripts/performance/real-catalog-preview-config.mjs",
  "utf8",
);
assert.ok(realCatalogScript.includes("realCatalogPreviewConfig("));
const realCatalog = realCatalogScript + "\n" + realCatalogConfig;
// Do not resurrect the old direct production-primary D1 binding merely to
// satisfy a source regex. The protected preview must use an isolated snapshot.
assert.ok(realCatalog.includes("requireIsolatedCatalogSnapshotTarget("));
assert.ok(realCatalog.includes("requireNoPrimaryD1PreviewBinding(config, dbId)"));
assert.ok(realCatalog.includes("requireMinimumRealCatalogSnapshot(fixture)"));
assert.ok(!realCatalog.includes("4bd657ac-8789-403e-a28c-93aba8d0a989"));
assert.ok(realCatalog.includes("verifyGeoEdgeIngress(origin, process.env.GITHUB_SHA)"));
assert.ok(realCatalog.includes('config.vars.COVE_GEO_PROBE_ENABLED = "1"'));
const geoWorker = readFileSync("src/storefront-strangler/worker.ts", "utf8");
assert.ok(geoWorker.includes('env.COVE_GEO_PROBE_ENABLED === "1"'));
assert.ok(
  geoWorker.includes('url.pathname === "/__cove_geo_probe"') ||
    geoWorker.includes('new URL(request.url).pathname === "/__cove_geo_probe"'),
);
assert.ok(geoWorker.includes("productionAcceptance &&"));

assert.ok(realCatalog.includes("assert.equal(config.workers_dev, false)"));
assert.ok(realCatalog.includes("config.services = []"));
assert.ok(realCatalog.includes("evidence.stageMobileLcp.p75Ms < 2500"));
assert.ok(realCatalog.includes("evidence.realCatalogParity.mismatchPercent < 10"));
assert.ok(realCatalog.includes("evidence.realCatalogParity.desktopMismatchPercent < 10"));
assert.ok(realCatalog.includes("evidence.cold.every((cold) => cold.ok && cold.ms < 1500)"));
const runbook = readFileSync("docs/LITERARY_LEGACY_DRAIN_CUTOVER.md", "utf8");
assert.match(runbook, /INSERT INTO cove_runtime_config\(key,value,updated_at\)/);
assert.match(runbook, /SET value='isolated',updated_at=datetime\('now'\)/);
assert.ok(runbook.includes("zero legacy literary jobs"));
console.log(
  "RELEASE_STAGE_GATES_PASS: main-only staging, concurrency, required rights/QA and owner timestamp checks",
);
