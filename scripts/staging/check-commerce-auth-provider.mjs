import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { probeAuthProviderSettings } from "../../src/features/fore/auth-provider-readiness.ts";

const config = readFileSync("wrangler.commerce-qa.stage.toml", "utf8");
const origin = config.match(/^SUPABASE_URL = "(https:\/\/[a-z0-9]+\.supabase\.co)"$/m)?.[1];
assert.ok(origin, "Exact QA provider origin is required");
const key = process.env.QA_SUPABASE_PUBLIC || "";
assert.ok(key, "Validated public authentication key is required");
const result = await probeAuthProviderSettings(origin, key);
console.log("QA_DIRECT_PROVIDER_READINESS", JSON.stringify(result));
assert.equal(result.available, true, "Direct QA provider settings contract failed");
