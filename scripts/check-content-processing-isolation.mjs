import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { build } from "esbuild";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "cove-content-processing-"));
try {
  await build({
    entryPoints: ["src/content-processing.worker.ts"],
    outfile: path.join(root, "content.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const {
    runContentProcessingTick,
    runBoundedLiteraryHandoffTick,
    LITERARY_HANDOFF_RECONCILE_CAP,
    LITERARY_HANDOFF_DISPATCH_CAP,
    contentAssetAttemptCap,
    CONTENT_LITERARY_TICK_CAPS,
    default: worker,
  } = await import(path.join(root, "content.mjs"));
  assert.equal(LITERARY_HANDOFF_RECONCILE_CAP, 8);
  assert.equal(LITERARY_HANDOFF_DISPATCH_CAP, 8);
  let reconciles = 0;
  let dispatches = 0;
  const reconcile = async () => ({ reconciled: "qa-" + ++reconciles });
  // cove_runtime_config literary_demand_only: '0' resumes the catalog-wide walk.
  const configDb = (value) => ({
    prepare: () => ({ first: async () => (value === null ? null : { value }) }),
  });
  const catalogWide = configDb("0");
  const dispatch = async () => ({ delivered: "qa-" + ++dispatches });
  const bounded = await runBoundedLiteraryHandoffTick(
    { FORE_LITERARY_DRAIN_RECONCILE_ENABLED: "1", DB: catalogWide },
    reconcile,
    dispatch,
  );
  assert.equal(bounded.reconciliation.length, 8);
  assert.equal(bounded.handoffs.length, 8);
  assert.equal(reconciles, 8);
  assert.equal(dispatches, 8);
  const stopped = await runBoundedLiteraryHandoffTick(
    { FORE_LITERARY_DRAIN_RECONCILE_ENABLED: "1", DB: catalogWide },
    async () => ({ skipped: "legacy_owner_changed" }),
    async () => ({ skipped: "canonical_owner_not_handoff" }),
  );
  assert.equal(stopped.reconciliation.length, 1);
  assert.equal(stopped.handoffs.length, 1);
  const noReconcile = await runBoundedLiteraryHandoffTick(
    { FORE_LITERARY_DRAIN_RECONCILE_ENABLED: "0", DB: catalogWide },
    async () => {
      throw Error("reconciliation must remain opt-in");
    },
    async () => ({ skipped: "no_handoffs" }),
  );
  assert.equal(noReconcile.reconciliation.length, 0);
  assert.equal(noReconcile.handoffs.length, 1);
  // Default (key absent): demand only. The catalog-wide walk never runs, even
  // when the reconcile flag is on; one demanded book is considered per tick.
  let demandCalls = 0;
  const demandOnly = await runBoundedLiteraryHandoffTick(
    { FORE_LITERARY_DRAIN_RECONCILE_ENABLED: "1", DB: configDb(null) },
    async () => {
      throw Error("catalog-wide reconciliation must not run in demand mode");
    },
    async () => ({ skipped: "no_handoffs" }),
    async () => ({ skipped: "no_demanded_books", call: ++demandCalls }),
  );
  assert.equal(demandOnly.reconciliation.length, 0);
  assert.equal(demandOnly.demanded.length, 1);
  assert.equal(demandCalls, 1);
  assert.equal(contentAssetAttemptCap(undefined), 1);
  assert.equal(contentAssetAttemptCap("4"), 4);
  assert.equal(contentAssetAttemptCap("40"), 4, "Dashboard cannot bypass cap");
  assert.equal(contentAssetAttemptCap("-20"), 0);
  assert.equal(contentAssetAttemptCap("garbage"), 0, "Malformed config fails closed");
  assert.deepEqual(CONTENT_LITERARY_TICK_CAPS, {
    maxSeeds: 8,
    maxPrepares: 1,
    maxDeferredSections: 1,
    maxInferences: 1,
  });
  await build({
    entryPoints: ["src/features/fore/literary-profiles.server.ts"],
    outfile: path.join(root, "literary.mjs"),
    bundle: true,
    platform: "node",
    format: "esm",
    logLevel: "silent",
  });
  const { boundedLiteraryTickCap } = await import(path.join(root, "literary.mjs"));
  assert.equal(boundedLiteraryTickCap(1, 4), 1);
  assert.equal(boundedLiteraryTickCap(100, 4), 4);
  assert.equal(boundedLiteraryTickCap(-1, 4), 4);
  assert.equal(boundedLiteraryTickCap(undefined, 50), 50);

  const calls = [];
  const runners = {
    assets: async () => {
      calls.push("assets");
      return { stored: 2 };
    },
    literary: async () => {
      calls.push("literary");
      return { analyzed: 2 };
    },
  };
  let canRead = true;
  let literaryOwner = "legacy";
  const env = {
    FORE_CONTENT_PROCESSOR_ENABLED: "0",
    FORE_CONTENT_PROCESSOR_ROLE: "assets",
    FORE_CONTENT_D1_ADMISSION_MAX_MS: "300",
    FORE_CONTENT_PIPELINE_EXTERNAL: "1",
    BUCKET: {},
    AI: {},
    DB: {
      prepare(sql) {
        if (sql === "SELECT value FROM cove_runtime_config WHERE key=?") {
          return {
            bind() {
              return {
                async first() {
                  return { value: "external" };
                },
              };
            },
          };
        }
        if (sql === "SELECT value FROM cove_runtime_config WHERE key='literary_processing_owner'") {
          return {
            async first() {
              return literaryOwner ? { value: literaryOwner } : null;
            },
          };
        }
        assert.equal(sql, "SELECT 1 AS ok", "Admission must not write to D1");
        return {
          async first() {
            if (!canRead) throw Error("D1 unavailable");
            return { ok: 1 };
          },
        };
      },
    },
  };

  assert.deepEqual(await runContentProcessingTick(env, runners), { skipped: "disabled" });
  env.FORE_CONTENT_PROCESSOR_ENABLED = "1";
  env.FORE_CONTENT_PROCESSOR_ROLE = "invalid";
  assert.deepEqual(await runContentProcessingTick(env, runners), { skipped: "invalid_role" });
  env.FORE_CONTENT_PROCESSOR_ROLE = "assets";
  assert.equal(
    (await runContentProcessingTick({ ...env, FORE_CONTENT_PIPELINE_EXTERNAL: "0" }, runners))
      .skipped,
    "legacy_scheduler_not_externalized",
  );
  const missing = { ...env, BUCKET: undefined };
  assert.equal((await runContentProcessingTick(missing, runners)).skipped, "missing_private_r2");
  assert.equal((await runContentProcessingTick(env, runners)).role, "assets");
  assert.deepEqual(calls, ["assets"], "Role must not execute any other job class");
  env.FORE_CONTENT_PROCESSOR_ROLE = "literary";
  assert.equal(
    (await runContentProcessingTick(env, runners)).skipped,
    "legacy_literary_claims_unfenced",
    "Unfenced legacy literary claims cannot be switched to an external Worker",
  );
  assert.deepEqual(calls, ["assets"]);
  const literaryRoles = [
    ["literary-prepare", { FORE_CONTENT_PREPARE_ENABLED: "1" }],
    ["literary-handoff", { FORE_CONTENT_PREPARE_ENABLED: "1", FORE_CONTENT_HANDOFF_ENABLED: "1" }],
    [
      "literary-infer",
      {
        FORE_CONTENT_PREPARE_ENABLED: "1",
        FORE_CONTENT_INFERENCE_ENABLED: "1",
        FORE_CONTENT_BUDGET_MODE: "isolated",
      },
    ],
  ];
  for (const [role, options] of literaryRoles) {
    const isolatedEnv = { ...env, ...options, FORE_CONTENT_PROCESSOR_ROLE: role };
    const custom = { ...runners, [role]: async () => calls.push(role) };
    assert.deepEqual(await runContentProcessingTick(isolatedEnv, custom), {
      skipped: "canonical_literary_owner_not_ready",
      role,
    });
    literaryOwner = "invalid";
    assert.deepEqual(await runContentProcessingTick(isolatedEnv, custom), {
      skipped: "canonical_literary_owner_not_ready",
      role,
    });
    literaryOwner = "legacy";
  }
  assert.deepEqual(calls, ["assets"], "Legacy ownership must not run isolated roles");
  literaryOwner = "draining";
  const prepared = await runContentProcessingTick(
    {
      ...env,
      FORE_CONTENT_PROCESSOR_ROLE: "literary-prepare",
      FORE_CONTENT_PREPARE_ENABLED: "1",
    },
    { ...runners, "literary-prepare": async () => calls.push("literary-prepare") },
  );
  assert.equal(prepared.role, "literary-prepare");
  literaryOwner = "legacy";
  env.FORE_CONTENT_PROCESSOR_ROLE = "assets";
  canRead = false;
  assert.equal((await runContentProcessingTick(env, runners)).skipped, "primary_unavailable");
  assert.deepEqual(calls, ["assets", "literary-prepare"], "Unavailable D1 defers work safely");
  assert.equal((await worker.fetch()).status, 404, "No remote mutation endpoint is exposed");

  const backend = fs.readFileSync("src/persistence-backend.worker.ts", "utf8");
  assert.match(backend, /FORE_CONTENT_PIPELINE_EXTERNAL === "1"/);
  assert.match(backend, /contentPipelineOwner\(env.DB, "assets"\)/);
  assert.match(backend, /contentPipelineOwner\(env.DB, "literary"\)/);
  assert.match(backend, /\(\) => runStoredAssetTick\(env\)/);
  assert.match(backend, /\(\) => runLiteraryProfileTick\(env\)/);
  assert.ok(
    backend.indexOf("const external =") < backend.indexOf("for (const run of work)"),
    "Old and new content cron execution must be gated by one operator-controlled switch",
  );
  console.log("Content Worker role, fail-closed admission, and handoff gates passed.");
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
