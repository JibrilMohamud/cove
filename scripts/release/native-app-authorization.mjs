import assert from "node:assert/strict";

// Only the isolated candidate deployment may consume the repository secret.
export function candidateDeploymentEnvironment(env) {
  assert.equal(env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF, "refs/pull/984/merge");
  assert.equal(env.GITHUB_HEAD_REF, "fix/cloudflare-full-application-migration");
  assert.equal(env.GITHUB_BASE_REF, "main");
  assert.equal(env.GITHUB_EVENT_NAME, "pull_request");
  const token = env.COVE_CF_FULL_APP_DEPLOY_TOKEN;
  assert.ok(
    typeof token === "string" && token.length >= 20 && !/\s/.test(token),
    "Missing or malformed COVE_CF_FULL_APP_DEPLOY_TOKEN",
  );
  const { COVE_CF_FULL_APP_DEPLOY_TOKEN: _token, ...rest } = env;
  return {
    ...rest,
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: "d26430caa63ec55f6612e32f36aca5e9",
  };
}
