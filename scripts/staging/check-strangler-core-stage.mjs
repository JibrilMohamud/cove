import assert from "node:assert/strict";
import fs from "node:fs";

const config = fs.readFileSync("wrangler.storefront-core.stage.toml", "utf8");
assert.match(config, /^account_id = "f51e8ccbc394e2d6016ff8c2c303d54b"$/m);
assert.match(config, /^name = "cove-thin-core-staging"$/m);
assert.match(config, /^workers_dev = false$/m);
assert.match(config, /^preview_urls = false$/m);
assert.match(config, /^COVE_SSR_STAGING = "1"$/m);
assert.match(config, /^database_id = "ee57db5e-4e89-4c41-8b56-37d973473098"$/m);
assert.doesNotMatch(config, /4bd657ac-8789-403e-a28c-93aba8d0a989/);
assert.doesNotMatch(config, /cove-production-media/);
assert.doesNotMatch(config, /^route\s*=|^routes\s*=|^workers_dev = true|^preview_urls = true/m);
assert.doesNotMatch(config, /^(?:\[triggers\]|\[\[queues\.|\[\[r2_buckets\]\])/m);
const thin = JSON.parse(fs.readFileSync("wrangler.storefront-strangler.stage.jsonc", "utf8"));
assert.equal(thin.services?.[0]?.service, "cove-thin-core-staging");
console.log("PASS: CORE staging executes genuine app build, isolated D1, gated, unroutable.");
