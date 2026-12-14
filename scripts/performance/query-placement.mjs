import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const endpoint = "https://api.globalping.io/v1/measurements";
const target = "cove-query-geo.cove-jibrilmohamud.workers.dev";
export const colos = ["ORD", "LAX", "DFW", "IAD"];
const cities = { ORD: "Chicago", LAX: "Los Angeles", DFW: "Dallas", IAD: "Ashburn" };
const midwest = [
  "Milwaukee",
  "Madison",
  "Rockford",
  "Indianapolis",
  "Detroit",
  "Grand Rapids",
  "Minneapolis",
  "Des Moines",
  "South Bend",
  "Fort Wayne",
];
const location = (city, limit) => ({ country: "US", city, limit });

export function observation(item) {
  const r = item.result || {};
  const ray = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === "cf-ray")?.[1];
  const ingress = /-([A-Z]{3})$/.exec(Array.isArray(ray) ? ray[0] : ray || "")?.[1];
  let body;
  try {
    if (!r.truncated && r.status === "finished") body = JSON.parse(r.rawBody);
  } catch {}
  return {
    country: item.probe?.country,
    city: item.probe?.city,
    asn: item.probe?.asn,
    status: r.statusCode,
    ingress,
    body,
  };
}
export function routeCandidate(item, revision, ipVersion) {
  const o = observation(item);
  if (
    o.status !== 200 ||
    o.country !== "US" ||
    o.body?.country !== "US" ||
    o.body.schema !== "cove.query-placement-route.v2" ||
    o.body.revision !== revision ||
    o.body.colo !== o.ingress ||
    !colos.includes(o.ingress) ||
    o.body.upstreamRequests !== 0 ||
    typeof o.city !== "string" ||
    !Number.isSafeInteger(o.asn) ||
    o.asn <= 0
  )
    return null;
  return {
    colo: o.ingress,
    ipVersion,
    location: { country: "US", city: o.city, asn: o.asn, limit: 1 },
  };
}
export function timedPairs(item, revision, expected, digest) {
  const o = observation(item);
  const b = o.body;
  assert.equal(o.country, "US");
  assert.equal(b?.country, "US");
  assert.equal(b.revision, revision);
  assert.equal(b.colo, o.ingress);
  if (
    o.status === 409 &&
    b.schema === "cove.query-placement-rejected.v2" &&
    b.expected === expected &&
    (expected === "ANY" ? !colos.includes(b.colo) : b.colo !== expected) &&
    b.upstreamRequests === 0 &&
    typeof o.ingress === "string" &&
    !Object.hasOwn(b, "rows")
  )
    return null;
  assert.equal(o.status, 200);
  assert.equal(b.schema, "cove.query-placement.v2");
  assert.ok(colos.includes(b.colo), "Timed result must identify an allowed ingress");
  if (expected !== "ANY") assert.equal(b.colo, expected);
  assert.equal(b.rows.length, 4);
  for (const pair of b.rows) {
    for (const arm of [pair.edge, pair.smart]) {
      assert.match(arm.digest, /^[a-f0-9]{64}$/);
      digest ??= arm.digest;
      assert.equal(arm.digest, digest);
      assert.ok(Number.isFinite(arm.ms) && arm.ms >= 0);
      assert.ok(Number.isFinite(arm.db) && arm.db >= 0);
    }
  }
  return { rows: b.rows, digest, colo: b.colo };
}

export async function measure(locations, path, ipVersion, { fetcher = fetch, wait = sleep } = {}) {
  const start = await fetcher(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      type: "http",
      target,
      locations,
      measurementOptions: { protocol: "HTTPS", ipVersion, request: { method: "GET", path } },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (start.status === 422) {
    // The provider explicitly rejected creation: no measurement ID or timed work.
    console.log("Measurement not admitted", path, ipVersion, await start.text());
    return null;
  }
  assert.equal(start.status, 202, "Globalping measurement creation: " + start.status);
  const { id } = await start.json();
  assert.match(id, /^[a-zA-Z0-9-]{10,100}$/);
  console.log("Measurement", path, ipVersion, id);
  for (let i = 0; i < 45; i++) {
    await wait(1000);
    let response;
    try {
      response = await fetcher(endpoint + "/" + id, { signal: AbortSignal.timeout(10000) });
    } catch (error) {
      if (i === 44) throw error;
      await wait(2000);
      continue;
    }
    // Polling an existing measurement is safe to retry. Never resubmit a
    // possibly admitted POST or discard an unsuccessful timed result.
    if ([429, 502, 503, 504].includes(response.status)) {
      const retryAfter = Number(response.headers.get("retry-after"));
      await wait(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000);
      continue;
    }
    assert.equal(response.status, 200);
    const result = await response.json();
    if (result.status !== "in-progress") {
      assert.equal(result.status, "finished");
      return { ...result, id };
    }
  }
  throw Error("Globalping measurement incomplete: " + id);
}

const initialLocations = [
  location("Chicago", 6),
  ...midwest.slice(0, 3).map((c) => location(c, 3)),
  ...["LAX", "DFW", "IAD"].map((c) => location(cities[c], 3)),
];
const requiredPairs = 12;
const probeBudget = 220;

function routeProof(o, revision) {
  return (
    o.status === 200 &&
    o.country === "US" &&
    o.body?.country === "US" &&
    o.body.schema === "cove.query-placement-route.v2" &&
    o.body.revision === revision &&
    typeof o.ingress === "string" &&
    o.body.colo === o.ingress &&
    o.body.upstreamRequests === 0
  );
}

function targetedPool(colo, round, networks) {
  const ip = round % 2 === 1 ? 6 : 4;
  if (round === 0 && networks[colo].size >= 3) {
    const known = [...networks[colo].values()].filter((c) => c.ipVersion === ip);
    if (known.length >= 3) {
      return { ip, locations: known.slice(0, 10).map((c) => c.location) };
    }
  }
  if (colo !== "ORD") return { ip, locations: [location(cities[colo], 6)] };
  const offset = (Math.floor(round / 2) * 3) % midwest.length;
  const nearby = [...midwest.slice(offset), ...midwest.slice(0, offset)].slice(0, 3);
  return {
    ip,
    locations: [location("Chicago", 6), ...nearby.map((c) => location(c, 2))],
  };
}

// Provider reuse takes a measurement ID, not a newly selected city/ASN.
// Replay the whole admitted cohort and never select or discard by latency.
export async function collectPlacement({
  revision,
  measure: run,
  save = () => {},
  pause = sleep,
  now = Date.now,
  budget = probeBudget,
}) {
  assert.match(revision, /^[a-f0-9]{40}$/);
  assert.ok(Number.isSafeInteger(budget) && budget > 0 && budget <= probeBudget);
  const rows = Object.fromEntries(colos.map((c) => [c, []]));
  const networks = Object.fromEntries(colos.map((c) => [c, new Map()]));
  const report = {
    revision,
    discovery: [],
    measurements: [],
    admissions: [],
    budget: { limit: budget, reserved: 0 },
    regions: {},
    passed: false,
  };
  let digest;
  const missing = () => colos.filter((c) => rows[c].length < requiredPairs);
  const canSpend = (count) => report.budget.reserved + count <= budget;
  const ids = new Set();
  const windows = {
    route: { count: 0, completed: 0 },
    timed: { count: 0, completed: 0 },
  };

  async function pace(path, count) {
    // The diagnostic binding allows 24 requests per minute. Even if all
    // selected networks unexpectedly converge on one colo, our own batches
    // cannot exhaust its allowance. Route and timed keys are independent.
    assert.ok(count <= 24);
    const window = path === "/route" ? windows.route : windows.timed;
    const remaining = Math.max(0, window.completed + 65000 - now());
    if (!remaining) window.count = 0;
    if (window.count + count > 24) {
      await pause(remaining);
      window.count = 0;
    }
    window.count += count;
    return window;
  }

  async function admitted(locations, path, ip, count) {
    if (!canSpend(count)) return null;
    const window = await pace(path, count);
    // Reserve requested rather than returned probes, including rejected creation.
    report.budget.reserved += count;
    save(report);
    let m;
    try {
      m = await run(locations, path, ip);
    } finally {
      window.completed = now();
    }
    if (!m) {
      report.admissions.push({ path, ip, count, accepted: false });
      save(report);
      return null;
    }
    assert.match(m.id, /^[a-zA-Z0-9-]{10,100}$/);
    assert.ok(!ids.has(m.id), "Repeated measurement ID");
    ids.add(m.id);
    assert.equal(m.status, "finished");
    assert.ok(Array.isArray(m.results) && m.results.length <= count);
    report.admissions.push({ path, ip, count, id: m.id, accepted: true });
    save(report);
    return m;
  }

  async function discover(pool, expected) {
    const count = pool.locations.reduce((sum, l) => sum + l.limit, 0);
    assert.ok(count > 0 && count <= 24);
    const m = await admitted(pool.locations, "/route", pool.ip, count);
    if (!m) return null;
    const observations = m.results.map(observation);
    report.discovery.push({ id: m.id, ip: pool.ip, expected, observations });
    save(report);
    const counts = {};
    for (const o of observations) {
      const key = (o.ingress || "unknown") + "/" + (o.status || "failed");
      counts[key] = (counts[key] || 0) + 1;
      if (o.status === 410) throw Error("Diagnostic endpoint expired; reprovision before dispatch");
      if (o.status === 503) throw Error("Diagnostic endpoint configuration invalid");
      if (o.status === 200) {
        assert.equal(o.body?.schema, "cove.query-placement-route.v2");
        assert.equal(o.body?.revision, revision, "Deployed diagnostic revision mismatch");
      }
    }
    console.log("Observed ingress", counts);
    for (const item of m.results) {
      const c = routeCandidate(item, revision, pool.ip);
      if (c) networks[c.colo].set(JSON.stringify(c), c);
    }
    // Do not submit a timed cohort containing unverified/unreachable probes.
    // Route-only failures have issued no catalog work and can be rediscovered.
    if (observations.some((o) => o.status === 429)) await pause(65000);
    if (!observations.length || !observations.every((o) => routeProof(o, revision))) return null;
    const wanted = expected === "ANY" ? missing() : [expected];
    if (!observations.some((o) => wanted.includes(o.ingress))) return null;
    return { id: m.id, ip: pool.ip, count: observations.length };
  }

  async function replay(cohort, expected) {
    const path = expected === "ANY" ? "/compare" : "/compare/" + expected;
    const m = await admitted(cohort.id, path, cohort.ip, cohort.count);
    if (!m) return null;
    const observations = m.results.map(observation);
    report.measurements.push({ id: m.id, cohort: cohort.id, expected, observations });
    save(report);
    assert.equal(m.results.length, cohort.count, "Incomplete timed cohort");
    const before = Object.fromEntries(colos.map((c) => [c, rows[c].length]));
    // Every timed response is final, including failures and slow measurements.
    // Only attested zero-work routing rejections may be replaced.
    for (const item of m.results) {
      const accepted = timedPairs(item, revision, expected, digest);
      if (!accepted) continue;
      digest = accepted.digest;
      rows[accepted.colo].push(...accepted.rows);
    }
    save(report);
    return colos.filter((c) => rows[c].length > before[c]);
  }

  try {
    // Discover broadly once and reuse the provider's exact cohort. All four
    // allowed ingresses contribute; a probe drifting between them is useful.
    const initial = await discover({ ip: 4, locations: initialLocations }, "ANY");
    if (initial) await replay(initial, "ANY");

    // Replenish deficits using small, rotating network/IP-family cohorts.
    // Discovery is driven by missing samples, not merely missing candidates.
    for (let round = 0; round < 8 && missing().length; round++) {
      for (const colo of missing()) {
        const pool = targetedPool(colo, round, networks);
        const count = pool.locations.reduce((sum, l) => sum + l.limit, 0);
        if (!canSpend(2 * count)) continue;
        const cohort = await discover(pool, colo);
        if (!cohort) continue;
        // Reuse an admitted small cohort for up to three fresh samples.
        // A zero-work drift on every probe causes new route discovery instead.
        for (let batch = 0; batch < 3 && rows[colo].length < requiredPairs; batch++) {
          const gained = await replay(cohort, colo);
          if (!gained?.includes(colo)) break;
        }
      }
    }
    assert.ok(!missing().length, "Insufficient actual ingress coverage: " + missing().join(", "));
    report.passed = true;
    return report;
  } catch (error) {
    report.error = String(error);
    throw error;
  } finally {
    for (const [colo, samples] of Object.entries(rows)) {
      const stats = {};
      for (const mode of ["edge", "smart"]) {
        const ms = samples.map((r) => r[mode].ms).sort((a, b) => a - b);
        stats[mode] = {
          p50: ms[Math.ceil(ms.length * 0.5) - 1] ?? null,
          p95: ms[Math.ceil(ms.length * 0.95) - 1] ?? null,
          placement: [...new Set(samples.map((r) => r[mode].placement))],
        };
      }
      report.regions[colo] = { pairs: samples.length, ...stats, digest };
      console.log("COVE_PLACEMENT", JSON.stringify({ colo, ...report.regions[colo] }));
    }
    save(report);
  }
}

async function main() {
  const directory = "artifacts/query-placement";
  mkdirSync(directory, { recursive: true });
  await collectPlacement({
    revision: process.env.COVE_PROBE_REVISION || "",
    measure,
    save: (report) => writeFileSync(directory + "/evidence.json", JSON.stringify(report, null, 2)),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
