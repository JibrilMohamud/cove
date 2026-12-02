import test from "node:test";
import assert from "node:assert/strict";
import { candidateDeploymentEnvironment } from "./native-app-authorization.mjs";

const fixture = {
  GITHUB_REPOSITORY: "JibrilMohamud/cove",
  GITHUB_REF: "refs/pull/984/merge",
  GITHUB_HEAD_REF: "fix/cloudflare-full-application-migration",
  GITHUB_BASE_REF: "main",
  GITHUB_EVENT_NAME: "pull_request",
  COVE_CF_FULL_APP_DEPLOY_TOKEN: "fixture-deployment-token-12345",
};
test("passes only the scoped deployment credential to Wrangler", () => {
  const result = candidateDeploymentEnvironment(fixture);
  assert.equal(result.CLOUDFLARE_API_TOKEN, fixture.COVE_CF_FULL_APP_DEPLOY_TOKEN);
  assert.equal(result.COVE_CF_FULL_APP_DEPLOY_TOKEN, undefined);
  assert.equal(result.CLOUDFLARE_ACCOUNT_ID, "d26430caa63ec55f6612e32f36aca5e9");
});
test("rejects missing credentials without logging values", () => {
  assert.throws(
    () => candidateDeploymentEnvironment({ ...fixture, COVE_CF_FULL_APP_DEPLOY_TOKEN: "" }),
    /GitHub did not supply/,
  );
});
test("rejects every unexpected deployment context", () => {
  for (const key of [
    "GITHUB_REPOSITORY",
    "GITHUB_REF",
    "GITHUB_HEAD_REF",
    "GITHUB_BASE_REF",
    "GITHUB_EVENT_NAME",
  ]) {
    assert.throws(() => candidateDeploymentEnvironment({ ...fixture, [key]: "unexpected" }));
  }
});
test("trims accidental surrounding whitespace", () => {
  const result = candidateDeploymentEnvironment({
    ...fixture,
    COVE_CF_FULL_APP_DEPLOY_TOKEN: "  " + fixture.COVE_CF_FULL_APP_DEPLOY_TOKEN + "\n",
  });
  assert.equal(result.CLOUDFLARE_API_TOKEN, fixture.COVE_CF_FULL_APP_DEPLOY_TOKEN);
});
test("distinguishes malformed values from missing secrets", () => {
  assert.throws(
    () => candidateDeploymentEnvironment({ ...fixture, COVE_CF_FULL_APP_DEPLOY_TOKEN: "short" }),
    /contains an invalid token value/,
  );
});
