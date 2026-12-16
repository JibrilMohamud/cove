import { resolve4, resolve6 } from "node:dns/promises";
import { isIP } from "node:net";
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
    address: r.resolvedAddress,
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
  // Start with the stable families from run #6. Keep both families in rotation.
  if (colo === "LAX" && slot < 2) return { location, ip: slot ? 4 : 6 };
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

// A provider measurement ID selects a probe, not a persistent network route.
// Admit each rotation by the actual ingress of every response. Keep partial
// rotations, including wrong-ingress timings, and rotate the probe on drift.
export const geographicBudget = 248;
export const regionalSamples = 56;
export const regionalPairs = 12;

const rejected = (r) => r.error === "rejected" && !r.id && !r.ray && !r.ok;
const matched = (entry) =>
  entry.probes.length === arms.length &&
  entry.probes.every(
    (r) => r.ok && r.colo === entry.requested && r.client === entry.probes[0].client,
  );

// The report independently rebuilds every cohort from the append-only ledger.
// Incomplete rotations cannot be combined across probes, ingress or rounds.
export function geographicEvidence(entries, proof) {
  const all = [],
    paired = [],
    regions = {};
  const ids = new Set();
  let valid = Array.isArray(entries),
    reserved = 0;
  for (const colo of colos) {
    const history = entries.filter((entry) => entry.requested === colo);
    let previous;
    let attempts = 0,
      failures = 0,
      drift = 0,
      unallocated = 0;
    const samples = [];
    let rounds = 0;
    for (const entry of history) {
      const first = entry.probes[0];
      if (
        entry.round !== attempts++ ||
        ![4, 6].includes(entry.ip) ||
        entry.probes.length < 1 ||
        entry.probes.length > 4 ||
        (entry.reuse != null &&
          (!previous ||
            !matched(previous) ||
            entry.reuse !== previous.probes[0].id ||
            entry.ip !== previous.ip))
      )
        valid = false;
      let pin = entry.reuse == null ? null : previous?.probes[0]?.pin;
      for (const [j, r] of entry.probes.entries()) {
        reserved++;
        if (
          r.arm !== arms[(entry.round + j) % 4] ||
          r.source !== (j === 0 ? (entry.reuse ?? null) : first.id)
        )
          valid = false;
        if (j === 0 && entry.probes.length === 1 && rejected(r)) {
          unallocated++;
          continue;
        }
        if (j === 0 && entry.reuse == null && r.pin) {
          pin = r.pin;
          if (
            pin.dns !== r.timings?.dns ||
            !Number.isFinite(pin.dns) ||
            pin.dns < 0 ||
            isIP(pin.address) !== entry.ip
          )
            valid = false;
        }
        if (pin || r.pin) {
          const charge = j === 0 && entry.reuse == null ? 0 : pin?.dns;
          if (
            !pin ||
            r.pin?.address !== pin.address ||
            r.pin?.dns !== pin.dns ||
            r.address !== pin.address ||
            r.ttfb !== r.timings?.total - r.timings?.download + charge
          )
            valid = false;
        }
        all.push(r);
        samples.push(r);
        if (
          !r.ok ||
          !r.id ||
          ids.has(r.id) ||
          r.version !== proof.version ||
          typeof r.client !== "string" ||
          !r.client ||
          r.primary !== ["authority", "full"].includes(r.arm)
        ) {
          failures++;
          valid = false;
        }
        if (r.id) ids.add(r.id);
        const stable =
          r.ok &&
          r.colo === colo &&
          r.client === first.client &&
          (j !== 0 || entry.reuse == null || r.client === previous?.probes[0].client);
        if (!stable) {
          drift++;
          if (j !== entry.probes.length - 1) valid = false;
        }
      }
      if (matched(entry) && (entry.reuse == null || first.client === previous?.probes[0].client)) {
        rounds++;
        paired.push(...entry.probes.map((r) => ({ ...r, requested: colo })));
      } else if (
        entry.probes.length < 4 &&
        !rejected(first) &&
        entry.probes.every((r) => r.ok && r.colo === colo && r.client === first.client) &&
        (entry.reuse == null || first.client === previous?.probes[0].client)
      ) {
        // A clean partial rotation is not a complete measurement.
        valid = false;
      }
      previous = entry;
    }
    regions[colo] = {
      attempts,
      timed: samples.length,
      failures,
      drift,
      unallocated,
      observed: [...new Set(samples.map((r) => r.colo || r.error || "unknown"))],
      matchedRounds: rounds,
    };
    if (samples.length < regionalSamples || rounds < regionalPairs) valid = false;
  }
  if (entries.some((entry) => !colos.includes(entry.requested)) || reserved > geographicBudget)
    valid = false;
  return { valid, reserved, all, paired, regions };
}

// Only pin destinations independently returned by DNS for this run's QA host.
// Keep the original virtual host and TLS SNI. Never trust a probe-supplied target.
async function addresses(host) {
  if (!host) return [];
  return (
    await Promise.all([resolve4(host).catch(() => []), resolve6(host).catch(() => [])])
  ).flat();
}

export async function geography(
  proof,
  save,
  send = measure,
  { wait = sleep, inventory, answers } = {},
) {
  const rows = [];
  const allowed = new Set(answers ?? (await addresses(proof.host)));
  const request = (pin) => (url, opts) => {
    if (!opts.body) return fetch(url, opts);
    const body = JSON.parse(opts.body);
    body.target = pin?.address ?? proof.host;
    if (pin) {
      body.measurementOptions.request.host = proof.host;
      delete body.measurementOptions.ipVersion;
    }
    return fetch(url, { ...opts, body: JSON.stringify(body) });
  };
  let stopped = false,
    used = 0;
  async function query(locations, arm, ip, pin) {
    if (stopped) return { error: "stopped", ok: false };
    try {
      const m = await send(locations, "/" + proof.key + "/" + arm, ip, { fetcher: request(pin) });
      if (!m) return { error: "rejected", ok: false };
      if (m.results.length !== 1) return { id: m.id, error: "unexpected-probe-count", ok: false };
      const row = { id: m.id, ...observation(m.results[0], arm, proof) };
      if (pin) {
        row.pin = pin;
        row.ttfb += pin.dns;
        if (row.address !== pin.address) row.ok = false;
      } else if (
        Array.isArray(locations) &&
        row.ok &&
        allowed.has(row.address) &&
        isIP(row.address) === ip &&
        Number.isFinite(row.timings.dns) &&
        row.timings.dns >= 0
      ) {
        row.pin = { address: row.address, dns: row.timings.dns };
      }
      return row;
    } catch (error) {
      if (/quota|429/i.test(error.message)) stopped = true;
      return { ok: false, error: stopped ? "quota" : "provider-failure" };
    }
  }
  save("geo", rows);
  const probes = inventory ?? (await directory());
  const states = colos.map((colo) => ({ colo, round: 0, candidate: 0, timed: 0, pairs: 0 }));
  const incomplete = (s) => !s.failed && (s.timed < regionalSamples || s.pairs < regionalPairs);

  async function rotate(state) {
    const { colo, anchor } = state;
    const { ip, location } = anchor || candidate(colo, state.candidate++, probes);
    const entry = {
      requested: colo,
      round: state.round++,
      ip,
      reuse: anchor?.id ?? null,
      location: anchor ? undefined : location,
      probes: [],
    };
    rows.push(entry);
    let first;
    state.anchor = undefined;
    for (let j = 0; j < 4; j++) {
      const arm = arms[(entry.round + j) % 4];
      const source = j === 0 ? entry.reuse : first.id;
      used++;
      const row = {
        ...(await query(source ?? [location], arm, ip, j ? first.pin : anchor?.pin)),
        arm,
        source,
      };
      entry.probes.push(row);
      save("geo", rows);
      if (j === 0) first = row;
      if (j === 0 && rejected(row)) break;
      state.timed++;
      if (!row.ok) {
        state.failed = true;
        break;
      }
      if (
        row.colo !== colo ||
        row.client !== first.client ||
        (j === 0 && anchor && row.client !== anchor.client)
      )
        break;
    }
    if (matched(entry) && (!anchor || first.client === anchor.client)) {
      state.pairs++;
      state.anchor = { id: first.id, ip, client: first.client, pin: first.pin };
    } else if (!state.failed) {
      // Avoid repeatedly selecting a known drifting network without a pause.
      await wait(250);
    }
  }

  // Reserve four slots per in-flight rotation before sending any calls.
  // A drift costs only the requests actually issued, not the remaining arms.
  // Rotate independently, so a rare ingress cannot consume the whole budget.
  while (!stopped && states.some(incomplete) && geographicBudget - used >= 4) {
    const batch = states
      .filter(incomplete)
      .sort((a, b) => a.pairs - b.pairs || a.timed - b.timed)
      .slice(0, Math.floor((geographicBudget - used) / 4));
    await Promise.all(batch.map(rotate));
  }
  const evidence = geographicEvidence(rows, proof);
  if (!evidence.valid)
    throw Error(
      "Incomplete or failed geographic observations: " + JSON.stringify(evidence.regions),
    );
}
