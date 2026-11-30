import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

// No repository secret. The separate control plane pins the OIDC audience,
// repository, workflow, checkout SHA, run and expiry before releasing a
// short-lived credential for the isolated, unroutable candidate Worker only.
assert.equal(process.env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
assert.equal(process.env.GITHUB_REF, "refs/pull/984/merge");
const audience = "cove-native-app-deploy";
const requestUrl = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
requestUrl.searchParams.set("audience", audience);
const broker =
  "https://cove-app-deploy-handoff.cove-jibrilmohamud.workers.dev/deployment-token";
let token;
for (let attempt = 0; attempt < 60; attempt++) {
  try {
    const response = await fetch(requestUrl, {
      headers: { Authorization: "Bearer " + process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("OIDC unavailable");
    const { value } = await response.json();
    const handoff = await fetch(broker, {
      method: "POST",
      headers: { Authorization: "Bearer " + value },
      signal: AbortSignal.timeout(15000),
    });
    if (handoff.ok) {
      const data = await handoff.json();
      if (typeof data.token === "string" && data.token.length >= 20) {
        token = data.token;
        break;
      }
    }
  } catch {
    // Never print the identity token or deployment credential.
  }
  if (attempt % 5 === 0) console.log("Awaiting exact-checkout candidate authorization");
  await new Promise((resolve) => setTimeout(resolve, 15000));
}
assert.ok(token, "No verified short-lived candidate authorization received");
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
