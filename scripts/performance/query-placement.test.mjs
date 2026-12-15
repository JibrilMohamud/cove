import test from "node:test";
import assert from "node:assert/strict";
import worker from "./query-placement-ingress.worker.mjs";
import { classify, collectPlacement, measure, regionalPool } from "./query-placement.mjs";

const revision = "a".repeat(40);
const digest = "b".repeat(64);
const origin = "https://cove-query-geo.cove-jibrilmohamud.workers.dev";
const probe = { country: "US", city: "Chicago", asn: 36352 };
let serial = 0;
const receipt = () => "00000000-0000-4000-8000-" + String(++serial).padStart(12, "0");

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

function accepted(colo, hash = digest) {
  const arm = {
    digest: hash,
    primary: false,
    sql: 1,
    region: "WNAM",
    ms: 5,
    db: 2,
    placement: null,
  };
  return item({
    schema: "cove.query-placement.v4",
    colo,
    country: "US",
    revision,
    receipt: receipt(),
    rows: Array.from({ length: 12 }, () => ({ edge: arm, smart: arm, regional: arm })),
  });
}

function rejected(colo, expected, rate = false) {
  return item(
    {
      schema: rate ? "cove.query-placement-rate-limited.v4" : "cove.query-placement-rejected.v4",
      colo,
      country: "US",
      expected,
      revision,
      upstreamRequests: 0,
    },
    rate ? 429 : 409,
  );
}

function gap(status = "failed") {
  return { probe, result: { status, rawBody: null, rawOutput: "probe unavailable" } };
}

function fakeProvider(steps) {
  let index = 0;
  const calls = [];
  const run = async (locations, path, ip) => {
    const step = steps[index++];
    assert.ok(step, "Unexpected extra measurement");
    assert.equal(path, "/compare/" + step.colo);
    assert.ok(Array.isArray(locations));
    const count = locations.reduce((sum, l) => sum + l.limit, 0);
    assert.ok(count <= 8);
    assert.ok((step.results || []).length <= count);
    const id = "measurement-" + index;
    calls.push({ path, ip, locations, id });
    return step.rejected ? null : { id, status: "finished", results: step.results };
  };
  return { run, calls, done: () => assert.equal(index, steps.length) };
}

function fakeClock() {
  let clock = 100000;
  const delays = [];
  return {
    delays,
    now: () => clock,
    pause: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
  };
}

test("one real regional ingress executes all twelve balanced triples within quota", async () => {
  const calls = [];
  const quotas = [];
  const service = (mode) => ({
    fetch: async () => {
      calls.push(mode);
      return Response.json({ digest, db: 1, primary: false, sql: 0.1, region: "WNAM" });
    },
  });
  const env = {
    REVISION: revision,
    EXPIRES: String(Date.now() + 60000),
    edge: service("edge"),
    smart: service("smart"),
    regional: service("regional"),
    LIMITER: {
      limit: async (options) => {
        quotas.push(options);
        return { success: true };
      },
    },
  };
  const result = await worker.fetch(request("/compare/ORD", "ORD"), env);
  assert.equal(result.status, 200);
  const raw = await result.text();
  assert.ok(Buffer.byteLength(raw) < 10000, "Provider HTTP body ceiling");
  const b = JSON.parse(raw);
  assert.equal(classify(item(b), revision, "ORD").rows.length, 12);
  assert.equal(calls.length, 36);
  for (let index = 0; index < 3; index++) {
    const column = calls.filter((_, i) => i % 3 === index);
    for (const mode of ["edge", "smart", "regional"])
      assert.equal(column.filter((x) => x === mode).length, 4);
  }
  const broken = structuredClone(b);
  broken.rows[0].regional.digest = "0".repeat(64);
  assert.throws(() => classify(item(broken), revision, "ORD"));
  assert.deepEqual(quotas, [{ key: "campaign", delta: 5 }]);
  const wrong = await worker.fetch(request("/compare/ORD", "CMH"), env);
  assert.equal(wrong.status, 409);
  assert.equal(classify(item(await wrong.json(), 409), revision, "ORD").kind, "route-rejected");
  const limited = await worker.fetch(request("/compare/ORD", "ORD"), {
    ...env,
    LIMITER: { limit: async () => ({ success: false }) },
  });
  assert.equal(limited.status, 429);
  assert.equal(classify(item(await limited.json(), 429), revision, "ORD").kind, "rate-rejected");
  assert.equal(calls.length, 36);
  assert.equal((await worker.fetch(request("/compare/ORD", "ORD", "CA"), env)).status, 404);
  assert.equal(
    (await worker.fetch(request("/compare/ORD", "ORD"), { ...env, EXPIRES: "0" })).status,
    410,
  );
  assert.equal((await worker.fetch(request("/compare/ORD?sql=x", "ORD"), env)).status, 404);
  assert.equal(calls.length, 36);
});

test("replay the real failure shape: valid ORD after an offline probe is retained", async () => {
  // Run 49200694898: a valid ORD receipt, one probe with no HTTP response,
  // another valid ORD receipt, and wrong-colo rejections in the same cohort.
  const f = fakeProvider([
    {
      colo: "ORD",
      results: [
        rejected("CMH", "ORD"),
        accepted("ORD"),
        gap(),
        accepted("ORD"),
        rejected("MSP", "ORD"),
      ],
    },
    { colo: "LAX", results: [accepted("LAX")] },
    { colo: "DFW", results: [accepted("DFW")] },
    { colo: "IAD", results: [accepted("IAD")] },
  ]);
  const clock = fakeClock();
  const report = await collectPlacement({ revision, measure: f.run, ...clock });
  f.done();
  assert.equal(report.passed, true);
  assert.equal(report.regions.ORD.pairs, 24);
  assert.equal(report.regions.ORD.receipts, 2);
  for (const colo of ["LAX", "DFW", "IAD"]) assert.equal(report.regions[colo].pairs, 12);
  assert.equal(report.outcomes["transport-gap"], 1);
  assert.equal(report.outcomes["route-rejected"], 2);
  assert.equal(report.measurements[0].observations[2].outcome, "transport-gap");
  assert.deepEqual(
    f.calls[0].locations.filter((l) => l.asn).map((l) => l.asn),
    [36352, 63949, 63473],
  );
  assert.ok(clock.delays.length > 0);
});

test("campaign rotates after no ORD ingress or unavailable probes and completes other regions", async () => {
  const f = fakeProvider([
    { colo: "ORD", results: [rejected("ATL", "ORD"), gap("offline")] },
    { colo: "LAX", results: [accepted("LAX")] },
    { colo: "DFW", results: [accepted("DFW")] },
    { colo: "IAD", results: [accepted("IAD")] },
    { colo: "ORD", rejected: true },
    { colo: "ORD", results: [rejected("ORD", "ORD", true), rejected("CMH", "ORD")] },
    { colo: "ORD", results: [accepted("ORD")] },
  ]);
  const report = await collectPlacement({ revision, measure: f.run, ...fakeClock() });
  f.done();
  assert.equal(report.passed, true);
  assert.equal(report.regions.ORD.pairs, 12);
  assert.equal(report.outcomes["rate-rejected"], 1);
  assert.equal(f.calls[4].ip, 6);
  assert.equal(f.calls[5].ip, 4);
  assert.equal(f.calls[6].ip, 6);
  assert.equal(report.measurements[4].admission, "provider-rejected");
  assert.ok(regionalPool("ORD", 2).locations.some((l) => l.city !== "Chicago"));
});

test("actual HTTP failure, truncated body, mismatched ingress and digest fail closed", () => {
  const good = accepted("ORD");
  assert.equal(classify(good, revision, "ORD").kind, "accepted");
  assert.throws(() => classify(good, revision, "IAD"));
  assert.throws(() => classify(good, "c".repeat(40), "ORD"));
  assert.throws(() => classify(good, revision, "ORD", "d".repeat(64)));
  const truncated = accepted("ORD");
  truncated.result.truncated = true;
  assert.throws(() => classify(truncated, revision, "ORD"));
  const missingBody = accepted("ORD");
  missingBody.result.rawBody = null;
  assert.throws(() => classify(missingBody, revision, "ORD"));
  const failed = item({ error: "placement arm failed" }, 502, "ORD");
  assert.throws(() => classify(failed, revision, "ORD"));
  const wrongRay = accepted("ORD");
  wrongRay.result.headers["CF-Ray"] = "abc-CMH";
  assert.throws(() => classify(wrongRay, revision, "ORD"));
  const expired = item({ error: "expired" }, 410, "ORD");
  assert.throws(() => classify(expired, revision, "ORD"), /expired/);
});

test("a corrupt timed result cannot be hidden by later success in the same cohort", async () => {
  const bad = accepted("ORD");
  bad.result.truncated = true;
  const f = fakeProvider([{ colo: "ORD", results: [accepted("ORD"), bad, accepted("ORD")] }]);
  let saved;
  await assert.rejects(
    collectPlacement({
      revision,
      measure: f.run,
      ...fakeClock(),
      save: (report) => {
        saved = structuredClone(report);
      },
    }),
  );
  f.done();
  assert.equal(saved.passed, false);
  assert.equal(saved.regions.ORD.pairs, 24);
  assert.equal(saved.outcomes["invalid-http-evidence"], 1);
  assert.ok(saved.error);
});

test("repeated receipts cannot count twice", async () => {
  const repeated = accepted("ORD");
  const f = fakeProvider([{ colo: "ORD", results: [repeated, repeated] }]);
  await assert.rejects(
    collectPlacement({ revision, measure: f.run, ...fakeClock() }),
    /Repeated timed receipt/,
  );
  f.done();
});

test("budget exhaustion does not permit incomplete regional acceptance", async () => {
  const f = fakeProvider([{ colo: "ORD", results: [rejected("CMH", "ORD")] }]);
  let saved;
  await assert.rejects(
    collectPlacement({
      revision,
      measure: f.run,
      budget: 6,
      ...fakeClock(),
      save: (report) => {
        saved = structuredClone(report);
      },
    }),
    /Insufficient actual ingress coverage/,
  );
  f.done();
  assert.equal(saved.passed, false);
  assert.equal(saved.budget.reserved, 6);
});

test("provider polling is retryable, but an admitted timed POST is not repeated", async () => {
  const calls = [];
  const result = await measure([{ country: "US", city: "Chicago", limit: 1 }], "/compare/ORD", 4, {
    wait: async () => {},
    fetcher: async (url, options) => {
      calls.push({ url, method: options.method, body: options.body });
      if (calls.length === 1) {
        const body = JSON.parse(options.body);
        assert.equal(body.measurementOptions.request.path, "/compare/ORD");
        return Response.json({ id: "admitted-measurement" }, { status: 202 });
      }
      if (calls.length === 2) return new Response(null, { status: 503 });
      return Response.json({ status: "finished", results: [] });
    },
  });
  assert.equal(result.id, "admitted-measurement");
  assert.equal(calls.filter((c) => c.method === "POST").length, 1);
  assert.equal(calls[1].url, calls[2].url);
});
