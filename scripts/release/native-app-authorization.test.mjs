import test from "node:test";
import assert from "node:assert/strict";
import { pollCandidateAuthorization } from "./native-app-authorization.mjs";

const opts = (responses, log = () => {}) => ({
  requestUrl: "https://oidc.invalid/",
  requestToken: "fixture-request-secret",
  broker: "https://broker.invalid/",
  fetchImpl: async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    assert.ok(next, "unexpected fetch");
    return next;
  },
  sleep: async () => {},
  log,
  attempts: 2,
});
const identity = () => Response.json({ value: "fixture-identity-secret" });
const status = (n) => new Response(null, { status: n });
test("reports unavailable broker, never credentials", async () => {
  const logs = [];
  await assert.rejects(pollCandidateAuthorization(opts([
    identity(), status(404), identity(), status(404),
  ], (s) => logs.push(s))), /last failure: broker_http_404/);
  assert.ok(logs.every((s) => s.includes("broker_http_404")));
  assert.doesNotMatch(logs.join(" "), /fixture/);
});
test("retries pending exact-run approval and returns valid handoff", async () => {
  const token = "fixture-candidate-token-12345";
  assert.equal(await pollCandidateAuthorization(opts([
    identity(), status(403), identity(), Response.json({ token }),
  ])), token);
});
test("fails immediately for invalid GitHub OIDC permission", async () => {
  await assert.rejects(pollCandidateAuthorization(opts([status(403)])), /github_oidc_http_403/);
});
test("rejects invalid broker responses without exposing contents", async () => {
  await assert.rejects(pollCandidateAuthorization(opts([
    identity(), Response.json({ token: "bad" }),
  ])), /broker_invalid_authorization/);
});
test("reports network failures without exposing exception details", async () => {
  await assert.rejects(pollCandidateAuthorization(opts([
    new Error("fixture-sensitive-transport-detail"), identity(), new Error("fixture-sensitive-detail"),
  ])), /last failure: broker_transport_error/);
});
