import assert from "node:assert/strict";

// Only a protected, exact-main, zero-traffic version upload may consume this credential.
export function candidateDeploymentEnvironment(env) {
  assert.equal(env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.match(env.GITHUB_SHA || "", /^[a-f0-9]{40}$/);
  assert.equal(env.COVE_REVIEWED_MAIN_SHA, env.GITHUB_SHA);
  assert.equal(env.COVE_CONFIRM_FRONTEND_UPLOAD, "true");
  const token = env.COVE_CF_FULL_APP_DEPLOY_TOKEN?.trim();
  assert.ok(
    token,
    "GitHub did not supply COVE_CF_FULL_APP_DEPLOY_TOKEN; check the exact Actions secret name and scope",
  );
  assert.ok(
    token.length >= 20 && !/\s/.test(token),
    "COVE_CF_FULL_APP_DEPLOY_TOKEN contains an invalid token value",
  );
  const { COVE_CF_FULL_APP_DEPLOY_TOKEN: _token, ...rest } = env;
  return {
    ...rest,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: "d26430caa63ec55f6612e32f36aca5e9",
  };
}
