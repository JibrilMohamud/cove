import test from "node:test";
import assert from "node:assert/strict";
import worker from "./query-placement-ingress.worker.mjs";
import { routeCandidate, timedPairs } from "./query-placement.mjs";
const revision = "a".repeat(40);
const digest = "b".repeat(64);
const origin = "https://cove-query-geo.cove-jibrilmohamud.workers.dev";
const probe = { country: "US", city: "Milwaukee", asn: 1234 };
function item(body, statusCode = 200, ray = body.colo) {
  return {
    probe,
    result: {
      status: "finished",
      statusCode,
      headers: { "CF-Ray": ["abc-" + ray] },
      rawBody: JSON.stringify(body),
    },
  };
}
function request(path, colo, country = "US") {
  const req = new Request(origin + path);
  Object.defineProperty(req, "cf", { value: { colo, country } });
  return req;
}
test("route discovery reveals real ingress without any catalog work; wrong route rejects before reads", async () => {
  let reads = 0;
  const service = {
    fetch: async () => {
      reads++;
      return Response.json({ digest, db: 1 });
    },
  };
  const env = {
    REVISION: revision,
    EXPIRES: String(Date.now() + 60_000),
    edge: service,
    smart: service,
    LIMITER: { limit: async () => ({ success: true }) },
  };
  const route = await worker.fetch(request("/route", "CMH"), env);
  assert.equal(route.status, 200);
  assert.equal((await route.json()).colo, "CMH");
  const rejected = await worker.fetch(request("/compare/ORD", "CMH"), env);
  assert.equal(rejected.status, 409);
  assert.equal(timedPairs(item(await rejected.json(), 409), revision, "ORD"), null);
  assert.equal(reads, 0);
  const accepted = await worker.fetch(request("/compare/ORD", "ORD"), env);
  assert.equal(accepted.status, 200);
  assert.equal(timedPairs(item(await accepted.json()), revision, "ORD").rows.length, 4);
  assert.equal(reads, 8);
  assert.equal((await worker.fetch(request("/route", "ORD", "CA"), env)).status, 404);
  assert.equal(
    (await worker.fetch(request("/route", "ORD"), { ...env, EXPIRES: "0" })).status,
    410,
  );
  assert.equal((await worker.fetch(request("/compare/ORD?sql=x", "ORD"), env)).status, 404);
  assert.equal(reads, 8);
});
test("route selection requires actual CF-Ray and revision, not probe city", () => {
  const body = {
    schema: "cove.query-placement-route.v2",
    colo: "ORD",
    country: "US",
    revision,
    upstreamRequests: 0,
  };
  assert.equal(routeCandidate(item(body), revision, 6).colo, "ORD");
  assert.equal(routeCandidate(item(body, 200, "CMH"), revision, 4), null);
  assert.equal(routeCandidate(item({ ...body, colo: "CMH" }), revision, 4), null);
  assert.equal(routeCandidate(item(body), "c".repeat(40), 4), null);
});
test("timed evidence fails closed for wrong ingress, digest drift, truncation or generic rejection", () => {
  const arm = { digest, ms: 5, db: 2, placement: null };
  const body = {
    schema: "cove.query-placement.v2",
    colo: "ORD",
    country: "US",
    revision,
    rows: Array.from({ length: 4 }, () => ({ edge: arm, smart: arm })),
  };
  assert.equal(timedPairs(item(body), revision, "ORD", digest).digest, digest);
  assert.throws(() => timedPairs(item(body), revision, "IAD", digest));
  assert.throws(() => timedPairs(item(body), revision, "ORD", "c".repeat(64)));
  const truncated = item(body);
  truncated.result.truncated = true;
  assert.throws(() => timedPairs(truncated, revision, "ORD", digest));
  assert.throws(() =>
    timedPairs(item({ ...body, colo: "CMH", upstreamRequests: 0 }, 409), revision, "ORD"),
  );
});
