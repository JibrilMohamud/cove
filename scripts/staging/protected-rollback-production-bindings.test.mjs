import test from "node:test";
import assert from "node:assert/strict";
import { verifyProductionRollbackVersions } from "./protected-rollback-production-bindings.mjs";

const owner = "cove-legal-authority-production";
function pair() {
  return ["25b6a3be-cff4-4fa9-b8c2-15c205121e8b", "189125c0-3f07-470b-9280-a3869fef4017"].map(
    (id) => ({
      id,
      resources: {
        script_runtime: { compatibility_date: "2026-09-01" },
        bindings: [
          {
            type: "service",
            name: "BUSINESS_OWNER",
            service: owner,
            environment: "production",
            entrypoint: "CoveBusinessEntrypoint",
          },
          { type: "secret_text", name: "FORE_BACKEND_TOKEN_SHA256" },
          { type: "plain_text", name: "FORE_ENVIRONMENT", text: "production" },
          { type: "plain_text", name: "COVE_PRODUCTION_PERSISTENCE_GATEWAY_ENABLED", text: "1" },
        ],
      },
    }),
  );
}
test("accepts the D1-unbound gateway pair and an unchanged gateway during owner rollback", () => {
  verifyProductionRollbackVersions(pair(), owner);
  const unchanged = pair();
  unchanged[1] = structuredClone(unchanged[0]);
  verifyProductionRollbackVersions(unchanged, owner);
});
test("rejects a restored direct writer, wrong owner, wrong entrypoint, disabled gate and changed runtime", () => {
  for (const mutate of [
    (v) =>
      v.resources.bindings.push({
        type: "d1",
        name: "DB",
        database_id: "4bd657ac-8789-403e-a28c-93aba8d0a989",
      }),
    (v) => {
      v.resources.bindings[0].service = "legacy-backend";
    },
    (v) => {
      v.resources.bindings[0].entrypoint = "default";
    },
    (v) => {
      v.resources.bindings[3].text = "0";
    },
    (v) => {
      v.resources.script_runtime.compatibility_date = "2020-01-01";
    },
  ]) {
    const versions = pair();
    mutate(versions[1]);
    assert.throws(() => verifyProductionRollbackVersions(versions, owner));
  }
});
