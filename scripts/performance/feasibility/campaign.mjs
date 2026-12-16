import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { arms, compare, capacity, phasePass, receipt, summary, waitUntil } from "./measure.mjs";
import { measure, colos, requiredPairs } from "../query-placement.mjs";
const e = process.env;
const [mode, index] = process.argv.slice(2);
mkdirSync("results", { recursive: true });
const save = (name, data) => writeFileSync("results/" + name + ".json", JSON.stringify(data));
const read = (name) => JSON.parse(readFileSync("results/" + name + ".json", "utf8"));
const proof = mode === "report" ? read("setup") : JSON.parse(e.PROOF);
assert.equal(proof.sha, e.GITHUB_SHA);
if (mode !== "report") {
  assert.equal(
    proof.host,
    "cove-shelf-qa-" +
      e.GITHUB_RUN_ID +
      "-a" +
      e.GITHUB_RUN_ATTEMPT +
      ".cove-jibrilmohamud.workers.dev",
  );
  assert.match(proof.key, /^[a-f0-9]{48}$/);
}
if (mode === "load") {
  const shard = Number(index);
  assert.ok([0, 1, 2, 3].includes(shard));
  const data = { runner: shard, comparison: await compare(proof, shard), phases: [] };
  save("runner" + shard, data);
  for (const phase of [0, 1]) {
    data.phases.push(await capacity(proof, shard, phase));
    save("runner" + shard, data);
  }
} else if (mode === "geo") {
  await waitUntil(proof.start + 60000);
  const rows = [];
  save("geo", rows);
  const pool = [
    ...[36352, 63949, 63473].map((asn) => ({ country: "US", city: "Chicago", asn, limit: 1 })),
    ...["Chicago", "Los Angeles", "Dallas", "Ashburn"].map((city) => ({
      country: "US",
      city,
      limit: 5,
    })),
  ];
  const fetcher = (url, opts) =>
    fetch(
      url,
      opts.body
        ? { ...opts, body: JSON.stringify({ ...JSON.parse(opts.body), target: proof.host }) }
        : opts,
    );
  // Up to 23 routing probes plus 14 x 4 arms x 4 probes = 247.
  // Select by ingress alone, before examining latency. No timed retries.
  const discovery = await measure(pool, "/" + proof.key + "/static", 4, { fetcher });
  const routes = (discovery?.results || []).map(({ probe, result }) => ({
    city: probe.city,
    asn: probe.asn,
    status: result.statusCode,
    provider: result.status,
    ...receipt(result.headers || {}, "static", proof),
  }));
  save("routes", { id: discovery?.id, routes });
  const locations = colos.map((colo, i) => {
    const route = routes.find((r) => r.colo === colo);
    return route
      ? { country: "US", city: route.city, asn: route.asn, limit: 1 }
      : { country: "US", city: ["Chicago", "Los Angeles", "Dallas", "Ashburn"][i], limit: 1 };
  });
  let matchedAnchor;
  for (let round = 0; round < 14; round++) {
    let anchor = matchedAnchor;
    for (let j = 0; j < 4; j++) {
      const arm = arms[(round + j) % 4];
      const entry = { round, arm, probes: [] };
      rows.push(entry);
      save("geo", rows);
      const m = await measure(anchor || locations, "/" + proof.key + "/" + arm, 4, { fetcher });
      if (!m) {
        entry.rejected = true;
        save("geo", rows);
        break;
      }
      anchor ??= m.id;
      entry.anchor = anchor;
      entry.id = m.id;
      for (const { probe, result: r } of m.results) {
        const info = receipt(r.headers || {}, arm, proof);
        const t = r.timings;
        const ttfb = t?.total - t?.download;
        entry.probes.push({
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
            Number.isFinite(ttfb) &&
            ttfb >= 0 &&
            t.download >= 0 &&
            t.firstByte >= 0,
        });
      }
      if (j === 0 && colos.every((c) => entry.probes.some((p) => p.colo === c)))
        matchedAnchor = m.id;
      save("geo", rows);
    }
  }
} else {
  assert.equal(mode, "report");
  const runners = [0, 1, 2, 3].map((i) => read("runner" + i));
  const geo = read("geo");
  const report = { productionCertified: false, sha: proof.sha, version: proof.version, checks: {} };
  const check = (k, rows, min) => {
    const s = summary(rows);
    report.checks[k] = { ...s, pass: s.pass && rows.length >= min };
  };
  const paired = [];
  for (let round = 0; round < 14; round++) {
    const batch = geo.filter((b) => b.round === round);
    if (
      batch.length !== 4 ||
      new Set(batch.map((b) => b.arm)).size !== 4 ||
      new Set(batch.map((b) => b.anchor)).size !== 1
    )
      continue;
    for (const p of batch[0].probes) {
      const matches = batch.map((b) =>
        b.probes.filter((x) => x.client === p.client && x.colo === p.colo),
      );
      if (matches.every((m) => m.length === 1))
        matches.forEach(([row], i) => paired.push({ ...row, arm: batch[i].arm, round }));
    }
  }
  const all = geo.flatMap((b) => b.probes);
  report.missingProbes = 56 * 4 - all.length;
  const comparison = runners.flatMap((r) => r.comparison);
  for (const arm of arms) {
    for (const warm of [false, true])
      check(
        arm + (warm ? "-warm" : "-fresh"),
        comparison.filter((x) => x.arm === arm && x.warm === warm),
        24,
      );
    for (const colo of colos)
      check(
        arm + "-" + colo,
        paired.filter((x) => x.arm === arm && x.colo === colo),
        requiredPairs,
      );
  }
  const timed = [...all, ...comparison];
  for (const phase of [0, 1]) {
    const rows = runners.flatMap((r) => r.phases[phase]);
    timed.push(...rows);
    report.checks["phase" + phase] = {
      ...summary(rows, true),
      pass: phasePass(rows, phase, proof.start),
    };
  }
  report.geoSamples = all.length;
  report.matchedSamples = paired.length;
  report.pass =
    proof.suppressionVerified &&
    geo.length === 56 &&
    geo.every((b) => b.id && b.probes.length === 4) &&
    timed.every((x) => x.ok && x.version === proof.version) &&
    new Set(timed.map((r) => r.ray)).size === timed.length &&
    Object.values(report.checks).every((c) => c.pass);
  save("report", report);
  console.log(JSON.stringify(report, null, 2));
  assert.equal(report.pass, true);
}
