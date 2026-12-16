import { arms, receipt } from "./measure.mjs";
import { colos, measure } from "../query-placement.mjs";

const cities = { ORD: "Chicago", LAX: "Los Angeles", DFW: "Dallas", IAD: "Ashburn" };
const networks = [36352, 63949, 63473];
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
export async function geography(proof, save, send = measure) {
  const routes = [],
    rows = [];
  const fetcher = (url, opts) =>
    fetch(
      url,
      opts.body
        ? { ...opts, body: JSON.stringify({ ...JSON.parse(opts.body), target: proof.host }) }
        : opts,
    );
  const query = async (locations, arm) => {
    const m = await send(locations, "/" + proof.key + "/" + arm, 4, { fetcher });
    if (!m) return { error: "rejected", ok: false };
    if (m.results.length !== 1) throw Error("unexpected probe count");
    return { id: m.id, ...observation(m.results[0], arm, proof) };
  };
  // A single-probe measurement ID pins the actual client. Re-selecting by
  // ASN after discovery can send the first timed sample to another colo.
  // 24 untimed routing probes maximum plus 224 fixed timed requests.
  const anchors = new Map();
  save("routes", routes);
  save("geo", rows);
  for (let i = 0; routes.length < 24 && anchors.size < 4; i++) {
    const missing = colos.filter((c) => !anchors.has(c)).slice(0, 24 - routes.length);
    const results = await Promise.allSettled(
      missing.map(async (colo) => {
        const location = { country: "US", city: cities[colo], limit: 1 };
        if (colo === "ORD" && i % 5 < networks.length) location.asn = networks[i % 5];
        const route = await query([location], "static");
        routes.push({ requested: colo, ...route });
        if (route.ok && route.colo === colo) anchors.set(colo, route);
      }),
    );
    save("routes", routes);
    const failure = results.find((x) => x.status === "rejected");
    if (failure) throw failure.reason;
  }
  if (anchors.size !== 4) throw Error("incomplete ingress discovery; see routes.json");
  const anchor = colos.map((c) => anchors.get(c).id).join("/");
  for (let round = 0; round < 14; round++) {
    for (let j = 0; j < 4; j++) {
      const arm = arms[(round + j) % 4];
      const entry = { round, arm, anchor, probes: [] };
      rows.push(entry);
      save("geo", rows);
      const results = await Promise.allSettled(
        colos.map(async (colo) => {
          const source = anchors.get(colo);
          const row = await query(source.id, arm);
          return {
            ...row,
            requested: colo,
            source: source.id,
            ok: row.ok && row.client === source.client,
          };
        }),
      );
      entry.probes = results.map((r, i) =>
        r.status === "fulfilled"
          ? r.value
          : { ok: false, requested: colos[i], error: "measurement-failed" },
      );
      if (entry.probes.every((p) => p.id)) entry.id = entry.probes.map((p) => p.id).join("/");
      save("geo", rows);
      const failure = results.find((r) => r.status === "rejected");
      if (failure) throw failure.reason;
    }
  }
}
