import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { mkdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const endpoint = "https://api.globalping.io/v1/measurements";
const target = "cove-query-geo.cove-jibrilmohamud.workers.dev";
export const colos = ["ORD", "LAX", "DFW", "IAD"];
export const requiredPairs = 12;
const cities = { ORD: "Chicago", LAX: "Los Angeles", DFW: "Dallas", IAD: "Ashburn" };
// Actual ORD ingress observed in run 49200694898, not city-label inference.
// Two networks returned timed ORD receipts; one returned route-only ORD.
const knownOrdNetworks = [36352, 63949, 63473];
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
const probeBudget = 160;
const batchLimit = 8;
const location = (city, limit) => ({ country: "US", city, limit });

export function observation(item) {
  const r = item.result || {};
  const rawRay = Object.entries(r.headers || {}).find(([k]) => k.toLowerCase() === "cf-ray")?.[1];
  const ray = Array.isArray(rawRay) ? rawRay[0] : rawRay;
  const ingress = /-([A-Z]{3})$/.exec(ray || "")?.[1];
  let body;
  try {
    if (!r.truncated && r.status === "finished") body = JSON.parse(r.rawBody);
  } catch {}
  return {
    country: item.probe?.country,
    city: item.probe?.city,
    asn: item.probe?.asn,
    providerStatus: r.status,
    status: r.statusCode,
    ray,
    ingress,
    truncated: Boolean(r.truncated),
    bodyPresent: Boolean(r.rawBody),
    detail: typeof r.rawOutput === "string" ? r.rawOutput.slice(0, 512) : undefined,
    body,
  };
}

export function classify(item, revision, expected, digest) {
  const o = observation(item);
  const b = o.body;
  assert.equal(o.country, "US");
  // No HTTP response is evidence of a provider/transport gap, not a valid
  // sample and not an attestation that the Worker performed zero work.
  // Retain it, charge the full request budget, and seek fresh evidence.
  if (
    !o.status &&
    !o.ray &&
    !o.bodyPresent &&
    !o.truncated &&
    ["failed", "offline", "finished"].includes(o.providerStatus)
  )
    return { kind: "transport-gap" };
  if (o.status === 410) throw Error("Diagnostic endpoint expired; reprovision before dispatch");
  if (o.status === 503) throw Error("Diagnostic endpoint configuration or service failure");
  assert.equal(b?.country, "US", "Missing or invalid HTTP evidence");
  assert.equal(b.revision, revision, "Deployed diagnostic revision mismatch");
  assert.equal(b.colo, o.ingress, "Worker ingress and CF-Ray disagree");
  assert.equal(typeof o.ingress, "string");
  if (
    o.status === 409 &&
    b.schema === "cove.query-placement-rejected.v4" &&
    b.expected === expected &&
    b.colo !== expected &&
    b.upstreamRequests === 0 &&
    !Object.hasOwn(b, "rows")
  )
    return { kind: "route-rejected" };
  if (
    o.status === 429 &&
    b.schema === "cove.query-placement-rate-limited.v4" &&
    b.expected === expected &&
    b.colo === expected &&
    b.upstreamRequests === 0 &&
    !Object.hasOwn(b, "rows")
  )
    return { kind: "rate-rejected" };
  assert.equal(o.status, 200);
  assert.equal(b.schema, "cove.query-placement.v4");
  assert.equal(b.colo, expected);
  assert.ok(colos.includes(b.colo));
  assert.match(b.receipt, /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
  assert.equal(b.rows.length, requiredPairs);
  for (const pair of b.rows) {
    for (const arm of [pair.edge, pair.smart, pair.regional]) {
      assert.equal(typeof arm.primary, "boolean");
      assert.ok(Number.isFinite(arm.sql) && arm.sql >= 0);
      assert.match(arm.digest, /^[a-f0-9]{64}$/);
      digest ??= arm.digest;
      assert.equal(arm.digest, digest);
      assert.ok(Number.isFinite(arm.ms) && arm.ms >= 0);
      assert.ok(Number.isFinite(arm.db) && arm.db >= 0);
      assert.ok(arm.placement === null || typeof arm.placement === "string");
    }
  }
  return { kind: "accepted", rows: b.rows, digest, receipt: b.receipt };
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
  if (start.status === 429) {
    throw Error("Globalping quota exhausted; see provider rate-limit headers before retrying");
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

export function regionalPool(colo, round) {
  const ip = round % 2 ? 6 : 4;
  if (colo !== "ORD") return { ip, locations: [location(cities[colo], 3)] };
  // Alternate known successful networks, larger Chicago city pools, and
  // surrounding networks. All are hints; only actual ingress admits work.
  if (round % 4 === 0) {
    return {
      ip,
      locations: [
        ...knownOrdNetworks.map((asn) => ({ ...location("Chicago", 1), asn })),
        location("Chicago", 3),
      ],
    };
  }
  if (round % 4 === 1) return { ip, locations: [location("Chicago", batchLimit)] };
  const offset = (Math.floor(round / 2) * 3) % midwest.length;
  const nearby = [...midwest.slice(offset), ...midwest.slice(0, offset)].slice(0, 3);
  return {
    ip,
    locations: [location("Chicago", 2), ...nearby.map((city) => location(city, 2))],
  };
}

// Each admitted request measures the fixed workload at the actual ingress.
// There is no route discovery/reselection gap between admission and timing.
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
  const receipts = new Set();
  const ids = new Set();
  const report = {
    schema: "cove.query-placement-campaign.v4",
    revision,
    methodology: "12 alternating paired service calls per actual-ingress receipt",
    budget: { limit: budget, reserved: 0 },
    measurements: [],
    outcomes: {},
    regions: {},
    passed: false,
  };
  let digest;
  let windowCount = 0;
  let completedAt = 0;
  const missing = () => colos.filter((c) => rows[c].length < requiredPairs);

  async function pace(count) {
    assert.ok(count > 0 && count <= batchLimit);
    const remaining = Math.max(0, completedAt + 65000 - now());
    if (!remaining) windowCount = 0;
    if (windowCount + count > batchLimit) {
      await pause(remaining);
      windowCount = 0;
    }
    windowCount += count;
  }

  async function batch(colo, pool) {
    const count = pool.locations.reduce((sum, l) => sum + l.limit, 0);
    if (report.budget.reserved + count > budget) return;
    await pace(count);
    report.budget.reserved += count;
    const entry = { colo, ip: pool.ip, requested: count, locations: pool.locations };
    report.measurements.push(entry);
    save(report);
    let m;
    try {
      m = await run(pool.locations, "/compare/" + colo, pool.ip);
    } finally {
      completedAt = now();
    }
    if (!m) {
      entry.admission = "provider-rejected";
      save(report);
      return;
    }
    assert.match(m.id, /^[a-zA-Z0-9-]{10,100}$/);
    assert.ok(!ids.has(m.id), "Repeated measurement ID");
    ids.add(m.id);
    assert.equal(m.status, "finished");
    assert.ok(Array.isArray(m.results) && m.results.length <= count);
    entry.id = m.id;
    entry.unallocated = count - m.results.length;
    entry.observations = m.results.map(observation);
    const errors = [];
    // Evaluate the entire cohort, including valid samples after a provider
    // gap. Keep every observation and never replace a bad HTTP receipt.
    for (const [index, item] of m.results.entries()) {
      const o = entry.observations[index];
      try {
        const result = classify(item, revision, colo, digest);
        o.outcome = result.kind;
        if (result.kind === "accepted") {
          assert.ok(!receipts.has(result.receipt), "Repeated timed receipt");
          receipts.add(result.receipt);
          digest = result.digest;
          rows[colo].push(...result.rows);
        }
      } catch (error) {
        o.outcome = "invalid-http-evidence";
        o.error = String(error);
        errors.push(o.error);
      }
      report.outcomes[o.outcome] = (report.outcomes[o.outcome] || 0) + 1;
    }
    save(report);
    console.log(
      "Regional cohort",
      colo,
      m.id,
      entry.observations.map((o) => o.outcome),
    );
    if (errors.length) throw Error(errors.join("; "));
  }

  try {
    // Round-robin so a rare ingress cannot consume another region's first
    // opportunity. Stop measuring a region once its real sample gate passes.
    for (let round = 0; round < 16 && missing().length; round++) {
      for (const colo of missing()) {
        await batch(colo, regionalPool(colo, round));
      }
      if (report.budget.reserved + 3 > budget) break;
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
      for (const mode of ["edge", "smart", "regional"]) {
        const ms = samples.map((r) => r[mode].ms).sort((a, b) => a - b);
        stats[mode] = {
          p50: ms[Math.ceil(ms.length * 0.5) - 1] ?? null,
          p95: ms[Math.ceil(ms.length * 0.95) - 1] ?? null,
          replicas: samples.filter((r) => r[mode].primary === false).length,
          regions: [...new Set(samples.map((r) => r[mode].region))],
          placement: [...new Set(samples.map((r) => r[mode].placement))],
        };
      }
      report.regions[colo] = {
        pairs: samples.length,
        receipts: samples.length / requiredPairs,
        ...stats,
        digest,
      };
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
