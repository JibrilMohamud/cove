import { geography, geographicEvidence, regionalSamples } from "./geography.mjs";
import { hostname } from "./endpoint.mjs";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { arms, compare, capacity, phasePass, summary, waitUntil } from "./measure.mjs";
import { colos, requiredPairs } from "../query-placement.mjs";
const e = process.env;
const [mode, index] = process.argv.slice(2);
mkdirSync("results", { recursive: true });
const save = (name, data) => writeFileSync("results/" + name + ".json", JSON.stringify(data));
const read = (name) => JSON.parse(readFileSync("results/" + name + ".json", "utf8"));
const proof = mode === "report" ? read("setup") : JSON.parse(e.PROOF);
assert.equal(proof.sha, e.GITHUB_SHA);
if (mode !== "report") {
  assert.equal(proof.host, hostname(e.GITHUB_RUN_ID, e.GITHUB_RUN_ATTEMPT, proof.subdomain));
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
  await geography(proof, save);
} else {
  assert.equal(mode, "report");
  const runners = [0, 1, 2, 3].map((i) => read("runner" + i));
  const geo = read("geo");
  const report = { productionCertified: false, sha: proof.sha, version: proof.version, checks: {} };
  const check = (k, rows, min) => {
    const s = summary(rows);
    report.checks[k] = { ...s, pass: s.pass && rows.length >= min };
  };
  const evidence = geographicEvidence(geo, proof);
  const { all, paired, regions } = evidence;
  report.regions = regions;
  report.geographicRequests = evidence.reserved;
  report.missingProbes = Object.values(regions).reduce(
    (sum, r) => sum + Math.max(0, regionalSamples - r.timed),
    0,
  );
  // Wrong-ingress or partial rotations are never used for paired inference,
  // but their latencies remain part of the acceptance evidence.
  for (const arm of arms)
    for (const colo of new Set(all.filter((r) => r.arm === arm).map((r) => r.colo)))
      check(
        "observed-" + arm + "-" + colo,
        all.filter((r) => r.arm === arm && r.colo === colo),
        1,
      );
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
    evidence.valid &&
    timed.every(
      (x) =>
        x.ok &&
        x.version === proof.version &&
        Number.isFinite(x.ttfb) &&
        x.ttfb >= 0 &&
        x.ttfb < 1500,
    ) &&
    new Set(timed.map((r) => r.ray)).size === timed.length &&
    Object.values(report.checks).every((c) => c.pass);
  save("report", report);
  console.log(JSON.stringify(report, null, 2));
  assert.equal(report.pass, true);
}
