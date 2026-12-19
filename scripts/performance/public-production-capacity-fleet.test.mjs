import assert from "node:assert/strict";
import { test } from "node:test";
import { geographicRequest, sample } from "./certify-public-production.mjs";
import {
  aggregateFleet,
  failedDiagnostics,
  FLEET_RUNNERS,
  FLEET_SIZE,
  PER_PHASE,
  planFleet,
  scheduledAt,
} from "./public-production-capacity-fleet.mjs";

const run = { sha: "a".repeat(40), runId: "1234", attempt: "1" };
const created = "2026-01-01T00:00:00Z";
// Runners 3, 10 and 17 resolve outside every enrolled territory.
const outside = new Set([3, 10, 17]);
const ready = Array.from({ length: FLEET_RUNNERS }, (_, runner) => ({
  name: outside.has(runner)
    ? "cove-capacity-ineligible-1-" + runner
    : "cove-capacity-ready-1-" + runner + "-" + runner.toString(16).padStart(64, "0"),
  expired: false,
  created_at: created,
}));

test("Globalping per-location limits and reuse IDs never include a global limit", () => {
  for (const locations of [[{ country: "US", city: "Chicago", limit: 1 }], "measurement-id"]) {
    const body = geographicRequest(locations);
    assert.deepEqual(body.locations, locations);
    assert.equal(Object.hasOwn(body, "limit"), false);
    assert.equal(body.measurementOptions.protocol, "HTTPS");
  }
});

test("HTTP 200 without server cards is not successful; HTTP 503 is retained", async () => {
  for (const [status, html, valid, failure] of [
    [200, '<article class="book-card"></article>', true, undefined],
    [200, "<html>unavailable</html>", false, "missing_server_cards"],
    [503, "<html>unavailable</html>", false, "http_status"],
  ]) {
    const row = await sample(0, async (_url, options) => {
      assert.equal(options.headers.accept, "text/html");
      return new Response(html, { status, headers: { "content-type": "text/html" } });
    });
    assert.equal(row.valid, valid);
    assert.equal(row.failure, failure);
    assert.equal(row.status, status);
  }
});

const at = (iso) => Date.parse(iso);
const report = (runner, iso, egress = runner.toString(16).padStart(64, "0")) => ({
  name: "cove-capacity-ready-1-" + runner + "-" + egress,
  expired: false,
  created_at: iso,
});
const outsideReport = (runner, iso) => ({
  name: "cove-capacity-ineligible-1-" + runner,
  expired: false,
  created_at: iso,
});

test("a quorum of eligible clients plans without waiting for clients GitHub has not started", () => {
  // Run #28: 2, 4 and 20 only started after others finished (job concurrency
  // cap), 18 and 23 reported late, 13 was in Canada. Waiting for all 24
  // timed out every client before any load was sent.
  const early = [0, 1, 3, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 19, 21, 22].map((r, i) =>
    report(r, "2026-12-19T08:52:" + String(28 + (i % 12)).padStart(2, "0") + "Z"),
  );
  const inventory = [...early, outsideReport(13, "2026-12-19T08:52:29Z")];
  // Not yet settled 30 s after the sixteenth eligible upload: no plan.
  assert.equal(planFleet(inventory, "1", at("2026-12-19T08:52:50Z")), null);
  const plan = planFleet(inventory, "1", at("2026-12-19T08:53:20Z"));
  assert.equal(plan.members.length, FLEET_SIZE);
  assert.ok(plan.members.every((m) => m.createdAt <= plan.readyAt));
  assert.deepEqual(plan.phaseStarts, [plan.readyAt + 75000, plan.readyAt + 165000]);
  assert.ok(plan.phaseStarts[0] > at("2026-12-19T08:53:20Z") + 10000);
  // Late clients (18, 23, then 2, 20, 4) see the identical plan and stand by.
  const later = [
    ...inventory,
    report(18, "2026-12-19T08:53:39Z"),
    report(23, "2026-12-19T08:55:13Z"),
    report(2, "2026-12-19T08:58:42Z"),
    report(20, "2026-12-19T08:58:41Z"),
    report(4, "2026-12-19T08:58:49Z"),
  ];
  assert.deepEqual(planFleet(later.reverse(), "1", at("2026-12-19T08:59:00Z")), plan);
  for (const r of [2, 4, 18, 20, 23, 13]) assert.ok(!plan.members.some((m) => m.runner === r));
  // Shards are assigned by runner order among members.
  assert.deepEqual(
    plan.members.map((m) => m.shard),
    Array.from({ length: FLEET_SIZE }, (_, i) => i),
  );
  assert.deepEqual(
    plan.members.map((m) => m.runner),
    [...plan.members.map((m) => m.runner)].sort((a, b) => a - b),
  );
});

test("members are the earliest eligible uploads, ties broken by runner", () => {
  const inventory = Array.from({ length: FLEET_RUNNERS }, (_, r) =>
    outside.has(r) ? outsideReport(r, created) : report(r, created),
  );
  const plan = planFleet(inventory, "1");
  assert.deepEqual(
    plan.members.map((m) => m.runner),
    [0, 1, 2, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 18],
  );
  assert.deepEqual(planFleet([...inventory].reverse(), "1"), plan);
  // An earlier upload displaces a lower-numbered later one.
  const shifted = inventory.map((a, i) =>
    i === 0 ? { ...a, created_at: "2026-01-01T00:01:00Z" } : a,
  );
  const next = planFleet(shifted, "1");
  assert.ok(!next.members.some((m) => m.runner === 0));
  assert.ok(next.members.some((m) => m.runner === 19));
  assert.equal(next.readyAt, Date.parse(created));
  assert.equal(planFleet(inventory, "2"), null, "another attempt's artifacts are ignored");
  assert.throws(() => planFleet([...inventory, inventory[0]], "1"), /Unexpected fleet runner/);
});

test("shared egress IPs never yield two members; too few independent clients cannot start", () => {
  const shared = "a".repeat(64);
  const inventory = Array.from({ length: FLEET_RUNNERS }, (_, r) =>
    report(r, created, r < 4 ? shared : undefined),
  );
  const plan = planFleet(inventory, "1");
  assert.equal(new Set(plan.members.map((m) => m.egress)).size, FLEET_SIZE);
  assert.deepEqual(
    plan.members.filter((m) => m.egress === shared).map((m) => m.runner),
    [0],
  );
  const allShared = inventory.map((a, r) => report(r, created, shared));
  assert.throws(() => planFleet(allShared, "1"), /Only 1 of 24 hosted clients/);
  // Still waiting while some clients have not reported.
  assert.equal(planFleet(allShared.slice(0, 20), "1"), null);
  const scarce = Array.from({ length: FLEET_RUNNERS }, (_, r) =>
    r < 11 ? outsideReport(r, created) : report(r, created),
  );
  assert.throws(() => planFleet(scarce, "1"), /Only 13 of 24 hosted clients/);
  assert.equal(planFleet(scarce.slice(0, 23), "1"), null);
});

function fixture() {
  const plan = planFleet(ready, run.attempt);
  return plan.members.map(({ shard, runner, egress }) => ({
    ...run,
    shard,
    runner,
    egress,
    plan,
    phases: plan.phaseStarts.map((start) =>
      Array.from({ length: PER_PHASE }, (_, index) => {
        const target = scheduledAt(start, shard, index);
        return {
          slot: index * FLEET_SIZE + shard,
          scheduledAtMs: target,
          launchedAtMs: target,
          launchDelayMs: 0,
          ttfbMs: 100,
          status: 200,
          valid: true,
          htmlContentType: true,
          cards: 24,
        };
      }),
    ),
  }));
}

test("exactly two synchronized 2,000-request cohorts pass without relaxing latency gates", () => {
  const shards = fixture();
  const phases = aggregateFleet(shards, run);
  assert.deepEqual(
    phases.map((phase) => phase.offered),
    [2000, 2000],
  );
  assert.ok(phases.every((phase) => phase.passed));
  assert.equal(phases[0].rows.at(-1).scheduledAtMs - phases[0].start, 19990);
  assert.equal(phases[1].start - phases[0].start, 90000);
  assert.throws(() => aggregateFleet(shards.slice(1), run), /Missing client results/);
  shards[0].phases[0][0].status = 503;
  assert.equal(aggregateFleet(shards, run)[0].passed, false);
  shards[0].phases[0][0].status = 200;
  shards[0].phases[0][0].ttfbMs = null;
  assert.equal(aggregateFleet(shards, run)[0].passed, false);
  shards[0].phases[0][0].ttfbMs = 1500;
  assert.equal(aggregateFleet(shards, run)[0].passed, false);
  shards[0].phases[0][0].ttfbMs = 100;
  shards[0].phases[0][0].launchedAtMs += 100;
  shards[0].phases[0][0].launchDelayMs = 100;
  assert.equal(aggregateFleet(shards, run)[0].passed, false);
});

test("diagnostic failure preserves latency evidence when no fleet was admitted", () => {
  const report = {
    cohorts: [
      { offered: 1, passed: true },
      { offered: 4, passed: false, p75Ms: 723 },
    ],
    geography: { passed: false, cohorts: [{ city: "Chicago", passed: false, p75Ms: 952 }] },
    browser: { passed: true },
  };
  assert.deepEqual(failedDiagnostics(report), [
    "concurrency 4 p75=723ms",
    "incomplete concurrency cohorts",
    "Chicago p75=952ms",
  ]);
});

test("city alone cannot certify ingress and a slow qualified probe still fails", async () => {
  const { targets, assessIngress } = await import("./certify-public-production.mjs");
  assert.deepEqual(
    targets.map((t) => t.colo),
    ["ORD", "LAX", "IAD", "DFW"],
  );
  for (const t of targets) {
    const rows = Array.from({ length: 4 }, () => ({
      ...t,
      country: "US",
      ray: "0123456789abcdef-" + t.colo,
      ttfbMs: 100,
      valid: true,
      launchDelayMs: 0,
    }));
    assert.equal(assessIngress(t, rows).status, "PASS");
    assert.equal(
      assessIngress(
        t,
        rows.map((x) => ({ ...x, colo: "ATL" })),
      ).status,
      "INCONCLUSIVE",
    );
    assert.equal(
      assessIngress(
        t,
        rows.map((x) => ({ ...x, ttfbMs: 950 })),
      ).status,
      "FAIL",
    );
  }
});

test("qualification binds independent DNS, TLS, source and observed ingress before page timing", async () => {
  const { qualifyRoute, pinnedRequest, targets, assessIngress } =
    await import("./certify-public-production.mjs");
  const t = targets[0],
    probe = { city: t.city, country: "US", asn: t.asn },
    address = "192.0.2.100",
    answers = new Set([address]);
  const r = {
    status: "finished",
    statusCode: 200,
    tls: { authorized: true },
    resolvedAddress: address,
    headers: { "CF-Ray": "0123456789abcdef-ORD" },
    timings: { dns: 33 },
  };
  const qualify = (overrides = {}, source = probe) =>
    qualifyRoute(t, source, { ...r, ...overrides }, answers, "measurement-id");
  const route = qualify();
  assert.equal(route.dns, 33);
  const req = pinnedRequest(route);
  assert.equal(req.target, address);
  assert.equal(req.measurementOptions.request.host, "www.covereads.com");
  assert.equal(req.measurementOptions.request.path, "/");
  assert.equal(req.locations, "measurement-id");
  for (const bad of [
    { resolvedAddress: "192.0.2.1" },
    { tls: { authorized: false } },
    { headers: { "cf-ray": "0123456789abcdef-DFW" } },
    { timings: { dns: -1 } },
    { statusCode: 503 },
  ])
    assert.equal(qualify(bad), null);
  assert.equal(qualify({}, { ...probe, asn: 123 }), null);
  assert.equal(assessIngress(t, []).status, "INCONCLUSIVE");
});

test("unobserved ingress has no numeric latency", async () => {
  const { assessIngress, targets } = await import("./certify-public-production.mjs");
  const empty = assessIngress(targets[0], []);
  assert.equal(empty.p75Ms, null);
  assert.equal(empty.maxMs, null);
  const errors = failedDiagnostics({ cohorts: [], geography: { cohorts: [empty] } });
  assert.ok(errors.includes("Chicago INCONCLUSIVE, observed ingress none"));
});
