import test from "node:test";
import assert from "node:assert/strict";
import worker from "./query-placement-ingress.worker.mjs";
import { collectPlacement, measure, routeCandidate, timedPairs } from "./query-placement.mjs";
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

function routingItem(colo, asn) {
  const result = item({
    schema: "cove.query-placement-route.v2",
    colo,
    country: "US",
    revision,
    upstreamRequests: 0,
  });
  result.probe = { country: "US", city: "Milwaukee", asn };
  return result;
}

function timingItem(colo, expected) {
  const allowed = ["ORD", "LAX", "DFW", "IAD"];
  if (!allowed.includes(colo) || (expected !== "ANY" && colo !== expected)) {
    return item(
      {
        schema: "cove.query-placement-rejected.v2",
        colo,
        country: "US",
        expected,
        revision,
        upstreamRequests: 0,
      },
      409,
    );
  }
  const arm = { digest, ms: 5, db: 2, placement: null };
  return item({
    schema: "cove.query-placement.v2",
    colo,
    country: "US",
    revision,
    rows: Array.from({ length: 4 }, () => ({ edge: arm, smart: arm })),
  });
}

function fakeProvider(steps) {
  let index = 0;
  const cohorts = new Map();
  const calls = [];
  const run = async (locations, path, ip) => {
    const step = steps[index++];
    assert.ok(step, "Unexpected extra measurement");
    assert.equal(path, step.path);
    const id = "measurement-" + index;
    const results =
      path === "/route"
        ? step.colos.map((colo, i) => routingItem(colo, 1000 + i))
        : step.colos.map((colo) => timingItem(colo, path.split("/")[2] || "ANY"));
    if (path === "/route") {
      assert.ok(Array.isArray(locations));
      cohorts.set(id, results.length);
      assert.ok(results.length <= locations.reduce((sum, l) => sum + l.limit, 0));
    } else {
      assert.equal(typeof locations, "string", "Must replay a verified cohort, not reselect");
      assert.equal(results.length, cohorts.get(locations));
    }
    if (step.corrupt) step.corrupt(results);
    calls.push({ path, ip, locations, id });
    return { id, status: "finished", results };
  };
  return { run, calls, done: () => assert.equal(index, steps.length) };
}

test("campaign recovers the observed ORD deficit despite complete cohort drift", async () => {
  const discovery = [
    ...Array(7).fill("ORD"),
    ...Array(5).fill("LAX"),
    ...Array(5).fill("DFW"),
    ...Array(5).fill("IAD"),
    "CMH",
    "DTW",
  ];
  const first = [
    "ORD",
    ...Array(6).fill("CMH"),
    ...Array(5).fill("LAX"),
    ...Array(5).fill("DFW"),
    ...Array(5).fill("IAD"),
    "CMH",
    "DTW",
  ];
  const f = fakeProvider([
    { path: "/route", colos: discovery },
    { path: "/compare", colos: first },
    { path: "/route", colos: ["ORD", "ORD", "ORD", "CMH"] },
    { path: "/compare/ORD", colos: ["CMH", "CMH", "DTW", "CMH"] },
    { path: "/route", colos: ["ORD", "ORD", "CMH"] },
    { path: "/compare/ORD", colos: ["ORD", "CMH", "CMH"] },
    { path: "/compare/ORD", colos: ["CMH", "ORD", "CMH"] },
  ]);
  let clock = 100000;
  const delays = [];
  const report = await collectPlacement({
    revision,
    measure: f.run,
    now: () => clock,
    pause: async (ms) => {
      delays.push(ms);
      clock += ms;
    },
  });
  f.done();
  assert.equal(report.passed, true);
  assert.equal(report.regions.ORD.pairs, 12);
  for (const colo of ["LAX", "DFW", "IAD"]) assert.equal(report.regions[colo].pairs, 20);
  assert.equal(f.calls[1].locations, f.calls[0].id);
  assert.equal(f.calls[5].locations, f.calls[4].id);
  assert.equal(f.calls[6].locations, f.calls[4].id);
  assert.equal(f.calls[4].ip, 6);
  assert.ok(delays.length > 0);
  assert.ok(report.budget.reserved <= report.budget.limit);
});

test("campaign retains failure evidence and never replaces a corrupt timed response", async () => {
  const f = fakeProvider([
    { path: "/route", colos: ["ORD", "LAX"] },
    {
      path: "/compare",
      colos: ["ORD", "LAX"],
      corrupt: (results) => {
        results[1].result.truncated = true;
      },
    },
  ]);
  let saved;
  await assert.rejects(
    collectPlacement({
      revision,
      measure: f.run,
      save: (report) => {
        saved = structuredClone(report);
      },
      pause: async () => {},
    }),
  );
  f.done();
  assert.equal(saved.passed, false);
  assert.equal(saved.measurements.length, 1);
  assert.equal(saved.regions.ORD.pairs, 4);
  assert.ok(saved.error);
});

test("campaign cannot pass if a limited budget prevents four-region coverage", async () => {
  const f = fakeProvider([{ path: "/route", colos: ["ORD", "LAX", "DFW", "IAD"] }]);
  let saved;
  await assert.rejects(
    collectPlacement({
      revision,
      measure: f.run,
      budget: 24,
      save: (report) => {
        saved = structuredClone(report);
      },
      pause: async () => {},
    }),
    /Insufficient actual ingress coverage/,
  );
  f.done();
  assert.equal(saved.passed, false);
  assert.equal(saved.budget.reserved, 24);
});

test("mixed cohort Worker only admits the original four real ingress regions", async () => {
  let reads = 0;
  const service = {
    fetch: async () => {
      reads++;
      return Response.json({ digest, db: 1 });
    },
  };
  const env = {
    REVISION: revision,
    EXPIRES: String(Date.now() + 60000),
    edge: service,
    smart: service,
    LIMITER: { limit: async () => ({ success: true }) },
  };
  for (const colo of ["ORD", "LAX", "DFW", "IAD"]) {
    const result = await worker.fetch(request("/compare", colo), env);
    assert.equal(result.status, 200);
    assert.equal(timedPairs(item(await result.json()), revision, "ANY").colo, colo);
  }
  const result = await worker.fetch(request("/compare", "CMH"), env);
  assert.equal(result.status, 409);
  assert.equal(timedPairs(item(await result.json(), 409), revision, "ANY"), null);
  assert.equal(reads, 32);
});

test("provider retries polling an admitted ID without repeating timed POST", async () => {
  const calls = [];
  const result = await measure("previous-measurement", "/compare/ORD", 4, {
    wait: async () => {},
    fetcher: async (url, options) => {
      calls.push({ url, method: options.method, body: options.body });
      if (calls.length === 1) {
        const body = JSON.parse(options.body);
        assert.equal(body.locations, "previous-measurement");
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
