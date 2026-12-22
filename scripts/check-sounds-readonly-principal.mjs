import assert from "node:assert/strict";
import fs from "node:fs";

const service = "cove-canonical-d1-readonly";
for (const file of [
  "wrangler.sounds-publication.prod-isolated.jsonc",
  "wrangler.sounds-publication.prod-disabled.jsonc",
]) {
  const config = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.equal(config.name, "cove-sounds-publication");
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.ok(!config.routes && !config.route);
  assert.ok(!config.d1_databases?.length, "Never regrant native canonical D1: " + file);
  assert.deepEqual(config.services, [{ binding: "COVE_CANONICAL_READONLY", service }]);
  assert.equal(config.vars.COVE_CANONICAL_READONLY_RPC, "1");
  assert.equal(config.vars.COVE_SOUNDS_MARKETS, "US");
  // Twice an hour: snapshots live 75 minutes, so one failed or skipped run is
  // covered by the next instead of taking station discovery offline.
  assert.deepEqual(config.triggers.crons, ["11,41 * * * *"], "Preserve half-hourly publication");
  assert.equal(config.r2_buckets[0].bucket_name, "cove-sounds-private-presentation");
  assert.equal(config.kv_namespaces[0].id, "544267f3cf604c1d8976f1b06d258e24");
}
const active = JSON.parse(
  fs.readFileSync("wrangler.sounds-publication.prod-isolated.jsonc", "utf8"),
);
const disabled = JSON.parse(
  fs.readFileSync("wrangler.sounds-publication.prod-disabled.jsonc", "utf8"),
);
assert.equal(active.vars.COVE_SOUNDS_PUBLICATION_ENABLED, "1");
assert.equal(disabled.vars.COVE_SOUNDS_PUBLICATION_ENABLED, "0");
const source = fs.readFileSync("src/storefront-strangler/sounds-publication.worker.ts", "utf8");
assert.match(source, /canonicalReadonlyD1\(env\.COVE_CANONICAL_READONLY\)/);
assert.match(source, /env\.SOURCE_DB\s*\|\|/);
assert.match(source, /COVE_CANONICAL_READONLY_RPC\s*!==\s*"1"/);
assert.doesNotMatch(source, /env\.SOURCE_DB\.prepare\(/);
const seed = fs.readFileSync("scripts/staging/seed-cove-sounds-private.mjs", "utf8");
assert.match(seed, /sounds_legacy_ci_seed_retired/);
assert.doesNotMatch(seed, /fetch\(|spawnSync|CLOUDFLARE_API_TOKEN/);
const observer = fs.readFileSync("scripts/staging/sounds-read-observer.worker.mjs", "utf8");
assert.doesNotMatch(observer, /\.put\(|\.delete\(|\.prepare\(/);
const workflow = fs.readFileSync(".github/workflows/cove-sounds-private-rollout.yml", "utf8");
assert.ok(!workflow.includes("secrets.CLOUDFLARE_API_TOKEN"));
assert.ok(!workflow.includes("secrets.COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN"));
const observation = workflow
  .split("  private-sounds-release:")[1]
  .split("  private-sounds-emergency-disable:")[0];
for (const name of [
  "COVE_CF_STAGE_DATA_PLANE_READ_TOKEN",
  "COVE_CF_WORKERS_METADATA_READ_TOKEN",
  "COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN",
])
  assert.ok(observation.includes("secrets." + name));
assert.doesNotMatch(
  observation,
  /COVE_CF_PROD_MAINTENANCE_TOKEN|wrangler deploy|secret put|--cleanup/,
);
const emergency = workflow.split("  private-sounds-emergency-disable:")[1];
assert.ok(
  emergency.includes("node scripts/release/verify-temporary-worker-maintenance.mjs sounds-disable"),
);
assert.ok(emergency.includes("secrets.COVE_CF_PROD_MAINTENANCE_TOKEN"));
const publisherDeploy = workflow.split("  private-sounds-publisher-deploy:")[1];
assert.ok(publisherDeploy, "Publisher deploy job required");
assert.ok(
  publisherDeploy.includes(
    "node scripts/release/verify-temporary-worker-maintenance.mjs sounds-publisher",
  ),
);
assert.match(
  publisherDeploy,
  /wrangler deploy --config wrangler\.sounds-publication\.prod-isolated\.jsonc/,
);
assert.doesNotMatch(publisherDeploy, /secret put|prod-disabled|d1 execute|d1 migrations/);
assert.ok(workflow.includes("secrets.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN"));
assert.ok(workflow.includes("inputs.disable_private_sounds == true"));
assert.ok(!workflow.includes("run: node scripts/staging/seed-cove-sounds-private.mjs"));

console.log(
  "PASS: active/disabled Sounds config has no native D1 or public route, preserves US hourly cron and private R2/KV, read service required",
);
