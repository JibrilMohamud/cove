import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { arms, phasePass, summary } from "./measure.mjs";
import { reviewRegional } from "./regional.mjs";

const read = (name) => {
  const path = "results/" + name + ".json";
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null;
};

export function campaignReport({
  proof,
  preflight,
  fleetCheck,
  admission,
  regional,
  schedule,
  runners,
  mode,
  sha,
}) {
  const report = {
    productionCertified: false,
    sha,
    mode,
    checks: {},
    failures: [],
    gaps: [],
  };
  const { failures, gaps, checks } = report;
  const finish = () => ({
    ...report,
    outcome: failures.length ? "FAIL" : gaps.length ? "INCONCLUSIVE" : "PASS",
    pass: !failures.length && !gaps.length,
  });
  if (preflight?.sha === sha) {
    const bad = preflight.probes?.find((r) => !r.ok && r.deliveryGap === false);
    if (bad) failures.push("setup response violated preflight: " + bad.arm);
    report.preflight = {
      attempts: preflight.probes?.length ?? 0,
      deliveryGaps: preflight.probes?.filter((r) => r.deliveryGap).length ?? 0,
    };
  }
  if (mode !== "setup-check" && fleetCheck?.outcome !== "PASS") {
    gaps.push(...(fleetCheck?.gaps || ["missing regional host connectivity receipt"]));
  }
  if (admission?.outcome === "INCONCLUSIVE") gaps.push("qualification admission failed");
  if (!proof || proof.sha !== sha || !proof.version) {
    gaps.push("missing or mismatched setup evidence");
    return finish();
  }
  report.version = proof.version;
  if (proof.suppressionVerified !== true) failures.push("suppression verification failed");
  const expectedPreflight = [
    ["static", true],
    ["prepared", true],
    ["authority", true],
    ["full", true],
    ["authority", false],
    ["full", false],
    ["authority", true],
    ["full", true],
  ];
  const observedPreflight = preflight?.probes
    ?.filter((r) => r.ok)
    .map((r) => [r.arm, r.allowed]);
  if (
    preflight?.sha !== sha ||
    preflight?.version !== proof.version ||
    JSON.stringify(observedPreflight) !== JSON.stringify(expectedPreflight)
  )
    gaps.push("incomplete setup preflight receipts");
  if (mode === "setup-check") return finish();
  if (fleetCheck?.sha !== sha || fleetCheck?.fleet !== regional?.fleet)
    gaps.push("regional fleet connectivity identity mismatch");
  const identities = fleetCheck?.identities || [];
  const verified = reviewRegional(regional, proof, mode, identities);
  failures.push(...verified.failures);
  gaps.push(...verified.gaps);
  report.regions = verified.regions;
  const timed = (verified.all || []).map((row) => ({ ...row, regional: true }));
  if (mode === "qualify") return finish();
  if (
    !schedule ||
    schedule.version !== proof.version ||
    schedule.sha !== sha ||
    !Number.isSafeInteger(schedule.start) ||
    schedule.start <= 0
  ) {
    gaps.push("capacity not admitted or missing schedule");
  }
  const start = schedule?.start;
  const comparison = [];
  const phases = [[], []];
  for (const [i, runner] of runners.entries()) {
    if (!runner || runner.runner !== i) {
      gaps.push("missing capacity runner " + i);
      continue;
    }
    comparison.push(...(runner.comparison || []));
    for (const phase of [0, 1]) phases[phase].push(...(runner.phases?.[phase] || []));
  }
  const check = (label, rows, count, sustained = false) => {
    const result = summary(rows, sustained);
    checks[label] = result;
    if (rows.length !== count) gaps.push(label + ": incomplete or extra samples");
    const observed = rows.filter((row) => Number.isInteger(row.status));
    if (observed.length !== rows.length) gaps.push(label + ": transport or dispatch gap");
    const measurements = observed.map((row) => ({ ...row, ok: row.responseOk ?? row.ok }));
    if (measurements.length === count && !summary(measurements, sustained).pass)
      failures.push(label + ": observed latency or correctness violation");
    if (observed.some((row) => row.responseOk === true && row.ok !== true))
      gaps.push(label + ": connection reuse mismatch");
  };
  for (const arm of arms) {
    for (const warm of [false, true]) {
      const rows = comparison.filter((x) => x.arm === arm && x.warm === warm);
      check(arm + (warm ? "-warm" : "-fresh"), rows, 24);
    }
  }
  timed.push(...comparison);
  for (const phase of [0, 1]) {
    const rows = phases[phase];
    timed.push(...rows);
    check("phase" + phase, rows, 2000, true);
    if (rows.length === 2000 && Number.isSafeInteger(start) && !phasePass(rows, phase, start))
      gaps.push("phase" + phase + ": sustained workload contract not established");
  }
  const rays = new Set();
  for (const row of timed) {
    if (!row.regional && !Number.isInteger(row.status)) {
      gaps.push("request without observed HTTP response");
      continue;
    }
    if (
      (row.responseOk ?? row.ok) !== true ||
      row.version !== proof.version ||
      !Number.isFinite(row.ttfb) ||
      row.ttfb < 0 ||
      row.ttfb >= 1500 ||
      (Number.isFinite(row.scheduledTtfb) && row.scheduledTtfb >= 1500)
    )
      failures.push("timed request failed identity, correctness or absolute latency");
    if (!row.ray || rays.has(row.ray)) gaps.push("missing or duplicated Ray ID");
    else rays.add(row.ray);
  }
  report.failures = [...new Set(failures)];
  report.gaps = [...new Set(gaps)];
  return finish();
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const mode = process.argv[2];
  assert.ok(["setup-check", "qualify", "campaign"].includes(mode));
  mkdirSync("results", { recursive: true });
  const report = campaignReport({
    proof: read("setup"),
    preflight: read("preflight"),
    fleetCheck: read("fleet-check"),
    admission: read("admission"),
    regional: read("regional"),
    schedule: read("schedule"),
    runners: [0, 1, 2, 3].map((i) => read("runner" + i)),
    mode,
    sha: process.env.GITHUB_SHA,
  });
  writeFileSync("results/report.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.outcome !== "PASS") process.exitCode = 1;
}
