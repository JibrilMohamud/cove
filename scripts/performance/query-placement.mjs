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
    b.colo !== expected &&
    b.upstreamRequests === 0 &&
    typeof o.ingress === "string" &&
    !Object.hasOwn(b, "rows")
  )
    return null;
  assert.equal(o.status, 200);
  assert.equal(b.schema, "cove.query-placement.v2");
  assert.equal(b.colo, expected);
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
  return { rows: b.rows, digest };
}

async function measure(locations, path, ipVersion) {
  const start = await fetch(endpoint, {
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
  if (start.status === 422 && path === "/route") {
    console.log("Route discovery unavailable", ipVersion, await start.text());
    return null;
  }
  assert.equal(start.status, 202, "Globalping measurement creation: " + start.status);
  const { id } = await start.json();
  assert.match(id, /^[a-zA-Z0-9-]{10,100}$/);
  console.log("Measurement", path, ipVersion, id);
  for (let i = 0; i < 45; i++) {
    await sleep(1000);
    const response = await fetch(endpoint + "/" + id, { signal: AbortSignal.timeout(15000) });
    assert.equal(response.status, 200);
    const result = await response.json();
    if (result.status !== "in-progress") {
      assert.equal(result.status, "finished");
      return { ...result, id };
    }
  }
  throw Error("Globalping measurement incomplete: " + id);
}

async function main() {
  const revision = process.env.COVE_PROBE_REVISION || "";
  assert.match(revision, /^[a-f0-9]{40}$/);
  const rows = Object.fromEntries(colos.map((k) => [k, []]));
  const candidates = Object.fromEntries(colos.map((k) => [k, new Map()]));
  const report = {
    revision,
    discovery: [],
    pins: [],
    measurements: [],
    regions: {},
    passed: false,
  };
  const directory = "artifacts/query-placement";
  mkdirSync(directory, { recursive: true });
  const save = () => writeFileSync(directory + "/evidence.json", JSON.stringify(report, null, 2));
  let digest;
  const remember = (result, ipVersion) => {
    if (!result) return;
    const observations = result.results.map(observation);
    report.discovery.push({ id: result.id, ipVersion, observations });
    const counts = {};
    for (const o of observations) {
      const key = (o.ingress || "unknown") + "/" + (o.status || "failed");
      counts[key] = (counts[key] || 0) + 1;
      if (o.status === 410) throw Error("Diagnostic endpoint expired; reprovision before dispatch");
      if (o.status === 200 && o.body?.schema === "cove.query-placement-route.v2")
        assert.equal(o.body.revision, revision, "Deployed diagnostic revision mismatch");
    }
    console.log("Observed ingress", counts);
    for (const item of result.results) {
      const c = routeCandidate(item, revision, ipVersion);
      if (c) candidates[c.colo].set(JSON.stringify(c), c);
    }
    save();
  };
  try {
    // Route-only discovery: diversify Chicago's surrounding networks and IP
    // families. A city label alone is never proof of Cloudflare ingress.
    const pools = [
      {
        ip: 4,
        locations: [
          location("Chicago", 12),
          ...midwest.slice(0, 5).map((c) => location(c, 4)),
          ...["LAX", "DFW", "IAD"].map((c) => location(cities[c], 5)),
        ],
      },
      {
        ip: 6,
        locations: [
          location("Chicago", 12),
          ...midwest.slice(0, 5).map((c) => location(c, 4)),
          ...["LAX", "DFW", "IAD"].map((c) => location(cities[c], 5)),
        ],
      },
      { ip: 4, locations: [...midwest.map((c) => location(c, 3)), location("Chicago", 12)] },
      { ip: 6, locations: [...midwest.map((c) => location(c, 3)), location("Chicago", 12)] },
    ];
    for (const pool of pools) {
      const missing = colos.filter((c) => !candidates[c].size);
      if (!missing.length) break;
      const locations = pool.locations.filter((l) =>
        l.city === "Chicago" || midwest.includes(l.city)
          ? missing.includes("ORD")
          : missing.some((c) => cities[c] === l.city),
      );
      // Include missing non-Chicago regions even on the Midwest fallback.
      for (const c of missing.filter((c) => c !== "ORD"))
        if (!locations.some((l) => l.city === cities[c])) locations.push(location(cities[c], 2));
      remember(await measure(locations, "/route", pool.ip), pool.ip);
    }
    // Pin one verified probe per network, then use the provider's prior
    // measurement ID to repeat that exact probe. Never select by timings.
    for (const colo of colos) {
      let pin;
      const options = [...candidates[colo].values()];
      for (let attempt = 0; attempt < 8 && rows[colo].length < 12; attempt++) {
        if (!pin) {
          const c = options.shift();
          if (!c) break;
          const m = await measure([c.location], "/route", c.ipVersion);
          const valid =
            m?.results?.length === 1 &&
            routeCandidate(m.results[0], revision, c.ipVersion)?.colo === colo;
          report.pins.push({
            colo,
            candidate: c,
            id: m?.id,
            valid: Boolean(valid),
            observations: m?.results?.map(observation),
          });
          save();
          if (!valid) continue;
          pin = { id: m.id, ipVersion: c.ipVersion };
        }
        const m = await measure(pin.id, "/compare/" + colo, pin.ipVersion);
        assert.equal(m.results.length, 1, "Pinned measurement must contain one probe");
        report.measurements.push({ colo, id: m.id, observation: observation(m.results[0]) });
        save();
        const accepted = timedPairs(m.results[0], revision, colo, digest);
        if (!accepted) {
          pin = undefined;
          continue;
        } // attested zero-work routing rejection only
        digest = accepted.digest;
        rows[colo].push(...accepted.rows);
      }
    }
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
    assert.ok(
      colos.every((c) => rows[c].length >= 12),
      "Insufficient actual ingress coverage: " +
        colos.filter((c) => rows[c].length < 12).join(", "),
    );
    report.passed = true;
  } finally {
    save();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
