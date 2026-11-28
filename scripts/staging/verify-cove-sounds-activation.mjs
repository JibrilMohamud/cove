import assert from "node:assert/strict";
import { inspectSoundsStorage, soundsAccount } from "./sounds-storage-readonly.mjs";

assert.equal(process.env.CLOUDFLARE_ACCOUNT_ID, soundsAccount);
assert.equal(process.env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
assert.equal(process.env.GITHUB_REF, "refs/heads/main");
assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
assert.equal(process.env.REVIEWED_SHA, process.env.GITHUB_SHA);
assert.match(process.env.GITHUB_SHA || "", /^[a-f0-9]{40}$/);
const dataToken = process.env.COVE_CF_STAGE_DATA_PLANE_READ_TOKEN || "";
const metadataToken = process.env.COVE_CF_WORKERS_METADATA_READ_TOKEN || "";
const inventoryToken = process.env.COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN || "";
assert.ok([dataToken, metadataToken, inventoryToken].every((t) => t.length >= 20));
assert.equal(new Set([dataToken, metadataToken, inventoryToken]).size, 3);
assert.ok(
  !process.argv.includes("--cleanup"),
  "Read-only observation creates no Worker to clean up",
);
// No deployment bearer, helper Worker, secret transfer or storage write.
// Content never enters the evidence: only station counts and denial results.
console.log(
  "COVE_SOUNDS_NATIVE_OBSERVATION_PASS",
  JSON.stringify(await inspectSoundsStorage({ dataToken, metadataToken })),
);
