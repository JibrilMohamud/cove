import { setTimeout as sleep } from "node:timers/promises";
import { arms, receipt } from "./measure.mjs";
import { colos, measure } from "../query-placement.mjs";

export function observation({ probe, result: r }, arm, proof) {
  const info = receipt(r.headers || {}, arm, proof);
  const t = r.timings;
  const ttfb = t?.total - t?.download;
  return {
    ...info,
    client: [probe.country, probe.city, probe.asn, probe.network].join("/"),
    status: r.statusCode,
    provider: r.status,
    timings: t,
    truncated: r.truncated,
    ttfb,
    ok:
      info.valid &&
      probe.country === "US" &&
      r.status === "finished" &&
      r.statusCode === 200 &&
      [t?.total, t?.download, t?.firstByte, ttfb].every((x) => Number.isFinite(x) && x >= 0),
  };
}

// A city is a search hint only. Run 49706726776 routed all 20 Chicago
// observations elsewhere. Vary network, IP family, metro and time.
const pools = {
  ORD: [
    "Chicago",
    "Milwaukee",
    "Madison",
    "Indianapolis",
    "Detroit",
    "Minneapolis",
    "Des Moines",
    "Grand Rapids",
    "South Bend",
    "Rockford",
  ],
  LAX: ["Los Angeles", "Irvine", "San Diego", "Las Vegas"],
  DFW: ["Dallas", "Fort Worth", "Plano", "Austin"],
  IAD: ["Ashburn", "Reston", "Washington", "Arlington"],
};
const prior = {
  ORD: [36352, 63949, 63473],
  LAX: [36352, 35916, 25820],
  DFW: [36352, 63949, 20473],
  IAD: [31898, 14618, 213230],
};
export function candidate(colo, i, inventory) {
  const cities = pools[colo],
    city = cities[0];
  // Use the live probe directory when available, avoiding repeated empty metros.
  const nearby = [
    ...new Set(
      inventory
        .filter((p) => p.country === "US" && cities.slice(1).includes(p.city))
        .map((p) => p.city),
    ),
  ];
  const alternatives = nearby.length ? nearby : cities.slice(1);
  const k = Math.floor(i / 4),
    slot = i % 4;
  const location = { country: "US", city, limit: 1 };
  if (slot === 0) location.asn = prior[colo][k % 3];
  if (slot === 2 || slot === 3) location.city = alternatives[k % alternatives.length];
  return { location, ip: slot === 1 || slot === 3 ? 6 : 4 };
}

async function directory() {
  try {
    const response = await fetch("https://api.globalping.io/v1/probes", {
      signal: AbortSignal.timeout(6000),
    });
    if (response.ok) {
      const probes = await response.json();
      if (Array.isArray(probes)) return probes.map((p) => p.location).filter(Boolean);
    }
  } catch {
    /* Static candidates remain available if listing fails. */
  }
  return [];
}

export async function geography(proof, save, send = measure, { wait = sleep, inventory } = {}) {
  const routes = [],
    rows = [];
  const fetcher = (url, opts) =>
    fetch(
      url,
      opts.body
        ? { ...opts, body: JSON.stringify({ ...JSON.parse(opts.body), target: proof.host }) }
        : opts,
    );
  let stopped = false;
  async function query(locations, arm, ip) {
    if (stopped) return { error: "stopped", ok: false };
    try {
      const m = await send(locations, "/" + proof.key + "/" + arm, ip, { fetcher });
      if (!m) return { error: "rejected", ok: false };
      if (m.results.length !== 1) return { id: m.id, error: "unexpected-probe-count", ok: false };
      return { id: m.id, ...observation(m.results[0], arm, proof) };
    } catch (error) {
      if (/quota|429/i.test(error.message)) stopped = true;
      return { ok: false, error: stopped ? "quota" : "provider-failure" };
    }
  }
  save("routes", routes);
  save("geo", rows);
  const probes = inventory ?? (await directory());
  const sessions = [];
  const active = new Set(colos);
  const attempts = new Map(colos.map((c) => [c, 0]));
  const pending = new Map();
  // Once selected, each client starts immediately. A missing region cannot
  // invalidate the raw measurements of the others or be filled by another colo.
  async function collect(colo, source) {
    for (let round = 0; round < 14 && !stopped; round++)
      for (let j = 0; j < 4 && !stopped; j++) {
        const arm = arms[(round + j) % 4];
        const row = await query(source.id, arm, source.ip);
        let entry = rows.find((e) => e.round === round && e.arm === arm);
        if (!entry) {
          entry = { round, arm, probes: [] };
          rows.push(entry);
        }
        entry.probes.push({
          ...row,
          requested: colo,
          source: source.id,
          ip: source.ip,
          ok: row.ok && row.client === source.client,
        });
        save("geo", rows);
      }
  }
  // 24 discovery requests and at most 224 timed requests. Confirm a
  // candidate on an independent connection before committing 56 slots.
  for (let wave = 0; active.size && !stopped && routes.length < 24; wave++) {
    if (wave >= 2) await wait(Math.min(20000, 3000 * (wave - 1)));
    const batch = [...active]
      .sort((a, b) => Number(pending.has(b)) - Number(pending.has(a)))
      .slice(0, 24 - routes.length);
    await Promise.all(
      batch.map(async (colo) => {
        const previous = pending.get(colo);
        const index = attempts.get(colo);
        const { ip, location } = previous || candidate(colo, index, probes);
        if (!previous) attempts.set(colo, index + 1);
        const route = await query(previous?.id ?? [location], "static", ip);
        const record = { requested: colo, ip, location, confirming: previous?.id, ...route };
        routes.push(record);
        pending.delete(colo);
        if (route.ok && route.colo === colo) {
          if (!previous) pending.set(colo, record);
          else if (previous.client === route.client) {
            record.selected = true;
            active.delete(colo);
            sessions.push(collect(colo, previous));
          }
        }
        save("routes", routes);
      }),
    );
  }
  await Promise.all(sessions);
  if (stopped) throw Error("Geographic measurement quota exhausted");
  if (active.size)
    throw Error("No confirmed ingress for " + [...active].join(", ") + ". See routes.json");
  if (rows.length !== 56 || rows.some((e) => e.probes.length !== 4 || e.probes.some((p) => !p.ok)))
    throw Error("Incomplete or failed geographic observations. See geo.json");
}
