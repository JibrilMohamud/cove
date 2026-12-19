import assert from "node:assert/strict";

// The reviewed stage template lives in the detached QA account
// (infra/detached-staging-resources.json maps e4cbb0ef -> ee57db5e).
export const STAGE_TEMPLATE_DB = "ee57db5e-4e89-4c41-8b56-37d973473098";

/** Pure derivation of the disposable real-catalog preview Worker config.
 * The hosted acceptance and its offline runtime test share this function so a
 * snapshot or flag the runtime does not accept fails in the pull request, not
 * only after a protected deployment returns 503. */
export function realCatalogPreviewConfig(
  template,
  { account, dbId, dbName, name, origin, v2, runId, sha, namespace },
) {
  const config = structuredClone(template);
  assert.equal(config.account_id, account);
  assert.equal(config.d1_databases[0].database_id, STAGE_TEMPLATE_DB);
  config.account_id = account;
  config.d1_databases[0].database_id = dbId;
  config.d1_databases[0].database_name = dbName;
  config.vars.COVE_STRANGLER_MODE = "isolated-real-catalog";
  config.vars.COVE_STRANGLER_DATABASE_ID = dbId;
  assert.equal(config.workers_dev, false);
  assert.equal(config.vars.COVE_STRANGLER_EXPERIENCE, "1");
  config.name = name;
  config.workers_dev = true;
  config.preview_urls = false;
  // The isolated fixture may contain legal metadata. Do not enable Cloudflare
  // Workers Logs for this disposable performance Worker or attach tail consumers.
  config.observability = { enabled: false };
  // All protected commerce, account, and reader delegation is separately
  // exercised with a fake CORE by the same-SHA local integration suite.
  config.services = [];
  // Keep the preview edge-local; forced remote placement adds a serving hop.
  delete config.placement;
  config.vars.FORE_PUBLIC_URL = origin;
  if (v2) {
    config.vars.COVE_GEO_PROBE_ENABLED = "1";
    config.vars.COVE_GEO_PROBE_RELEASE_SHA = sha;
    config.vars.COVE_STRANGLER_READ_MODEL = "2";
    config.vars.COVE_PRESENTATION_PREFIX = `campaign/${runId}/real/`;
    config.r2_buckets = [
      { binding: "PRESENTATION", bucket_name: "cove-strangler-private-presentation-stage" },
    ];
    // Isolated experiment only; no customer gateway has this binding/flag.
    config.kv_namespaces = [{ binding: "PRESENTATION_KV", id: namespace }];
    config.vars.COVE_PRESENTATION_KV_ACCELERATE = "1";
  }
  config.vars.COVE_SSR_DIAGNOSTICS = "1";
  return config;
}
