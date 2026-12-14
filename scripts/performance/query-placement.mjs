import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
const endpoint = "https://api.globalping.io/v1/measurements";
const target = "cove-query-geo.cove-jibrilmohamud.workers.dev";
const cities = { ORD: "Chicago", LAX: "Los Angeles", DFW: "Dallas", IAD: "Ashburn" };
const rows = Object.fromEntries(Object.keys(cities).map((k) => [k, []]));
let digest;
for (let trial = 0; trial < 3; trial++) {
  const locations = Object.entries(cities)
    .filter(([k]) => rows[k].length < 12)
    // A Chicago probe can be served by ATL or CMH. Use the wider Chicago
    // pool from the owned canary campaign. Accept only observed ORD rays.
    .map(([colo, city]) => ({ city, country: "US", limit: colo === "ORD" ? 30 : 6 }));
  if (!locations.length) break;
  const start = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      type: "http",
      target,
      locations,
      measurementOptions: { protocol: "HTTPS", request: { method: "GET", path: "/compare" } },
    }),
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(start.status, 202);
  const { id } = await start.json();
  assert.match(id, /^[a-zA-Z0-9-]{10,100}$/);
  console.log("Measurement", id);
  let result;
  for (let i = 0; i < 45; i++) {
    await sleep(1500);
    const response = await fetch(endpoint + "/" + id, { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    result = await response.json();
    if (result.status !== "in-progress") break;
  }
  assert.equal(result.status, "finished");
  const routing = {};
  for (const { probe, result: r } of result.results) {
    const outcome = String(r.statusCode || r.status);
    routing[outcome] = (routing[outcome] || 0) + 1;
    if (probe.country !== "US" || r.statusCode !== 200 || r.truncated || r.status !== "finished")
      continue;
    const ray = Object.entries(r.headers).find(([k]) => k.toLowerCase() === "cf-ray")?.[1];
    const { colo, rows: pairs, revision } = JSON.parse(r.rawBody);
    if (!Object.hasOwn(cities, colo) || !String(ray).endsWith("-" + colo)) continue;
    assert.equal(revision, process.env.COVE_PROBE_REVISION);
    assert.equal(pairs.length, 4);
    for (const pair of pairs) {
      for (const arm of [pair.edge, pair.smart]) {
        assert.match(arm.digest, /^[a-f0-9]{64}$/);
        digest ??= arm.digest;
        assert.equal(arm.digest, digest);
        assert.ok(Number.isFinite(arm.ms) && arm.ms >= 0);
      }
      rows[colo].push(pair);
    }
  }
  console.log("Routing", routing);
}
for (const [colo, samples] of Object.entries(rows)) {
  const stats = {};
  for (const mode of ["edge", "smart"]) {
    const ms = samples.map((r) => r[mode].ms).sort((a, b) => a - b);
    stats[mode] = {
      p50: ms[Math.ceil(ms.length * 0.5) - 1],
      p95: ms[Math.ceil(ms.length * 0.95) - 1],
      placement: [...new Set(samples.map((r) => r[mode].placement))],
    };
  }
  console.log("COVE_PLACEMENT", JSON.stringify({ colo, pairs: samples.length, ...stats, digest }));
}
assert.ok(
  Object.values(rows).every((s) => s.length >= 12),
  "Insufficient actual ingress coverage",
);
