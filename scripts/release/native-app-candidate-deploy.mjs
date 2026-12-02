import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { pollCandidateAuthorization } from "./native-app-authorization.mjs";

// No repository secret. The separate control plane pins the OIDC audience,
// repository, workflow, checkout SHA, run and expiry before releasing a
// short-lived credential for the isolated, unroutable candidate Worker only.
assert.equal(process.env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
assert.equal(process.env.GITHUB_REF, "refs/pull/984/merge");
const audience = "cove-native-app-deploy";
assert.ok(process.env.ACTIONS_ID_TOKEN_REQUEST_URL, "GitHub OIDC URL unavailable (id-token: write required)");
const requestUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
requestUrl.searchParams.set("audience", audience);
const broker = "https://cove-app-deploy-handoff.cove-jibrilmohamud.workers.dev/deployment-token";
const token = await pollCandidateAuthorization({
  requestUrl,
  requestToken: process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
  broker,
});
console.log("::add-mask::" + token);
const result = spawnSync(
  "npm",
  [
    "exec",
    "--yes",
    "--package=wrangler@4.151.0",
    "--",
    "wrangler",
    "deploy",
    "--config",
    "wrangler.frontend.production.toml",
  ],
  {
    stdio: "inherit",
    env: {
      ...process.env,
      CLOUDFLARE_API_TOKEN: token,
      CLOUDFLARE_ACCOUNT_ID: "d26430caa63ec55f6612e32f36aca5e9",
    },
  },
);
if (result.error || result.status !== 0) process.exit(1);
