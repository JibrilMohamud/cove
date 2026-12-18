import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { assessPublicSamples, sample } from "./certify-public-production.mjs";
import { RELEASE_PERFORMANCE_POLICY } from "./canonical-stage-thresholds.mjs";

export const FLEET_SIZE = 16;
export const PER_PHASE = 125;
export const PHASE_GAP_MS = 90000;
const origin = "https://www.covereads.com";
const capacityDir = "artifacts/capacity";
const reportPath = "artifacts/final-release/performance.json";
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));

function identity(env = process.env) {
  assert.equal(env.GITHUB_REPOSITORY, "JibrilMohamud/cove");
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.match(env.GITHUB_SHA || "", /^[a-f0-9]{40}$/);
  assert.match(env.GITHUB_RUN_ID || "", /^[0-9]+$/);
  assert.match(env.GITHUB_RUN_ATTEMPT || "", /^[0-9]+$/);
  return { sha: env.GITHUB_SHA, runId: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT };
}

function shardNumber() {
  const shard = Number(process.env.COVE_CAPACITY_SHARD);
  assert.ok(Number.isInteger(shard) && shard >= 0 && shard < FLEET_SIZE);
  return shard;
}

async function egressDigest(run) {
  // Cloudflare observes the real request address. No IP override, proxy,
  // forged visitor identity or exemption from the public rate limit.
  const response = await fetch(origin + "/cdn-cgi/trace", {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, 200, "Cloudflare egress verification failed");
  const body = await response.text();
  const address = /^ip=([^\r\n]+)$/m.exec(body)?.[1];
  assert.ok(isIP(address || ""), "Cloudflare did not report a valid egress IP");
  return sha256(run.runId + ":" + run.attempt + ":" + address);
}

export function planFleet(artifacts, attempt) {
  const prefix = "cove-capacity-ready-" + attempt + "-";
  const entries = artifacts.filter((artifact) => artifact.name.startsWith(prefix));
  if (entries.length < FLEET_SIZE) return null;
  assert.equal(entries.length, FLEET_SIZE, "Unexpected number of fleet readiness artifacts");
  const members = entries.map((artifact) => {
    const match = /^(\d+)-([a-f0-9]{64})$/.exec(artifact.name.slice(prefix.length));
    assert.ok(match && !artifact.expired, "Invalid or expired readiness artifact");
    const shard = Number(match[1]);
    const createdAt = Date.parse(artifact.created_at);
    assert.ok(Number.isFinite(createdAt));
    return { shard, egress: match[2], createdAt };
  });
  members.sort((a, b) => a.shard - b.shard);
  assert.ok(
    members.every((member, index) => member.shard === index),
    "Fleet shard missing",
  );
  assert.equal(
    new Set(members.map((member) => member.egress)).size,
    FLEET_SIZE,
    "Hosted clients share an egress IP; no sustained load is authorized",
  );
  const first = Math.max(...members.map((member) => member.createdAt)) + 45000;
  return { members, phaseStarts: [first, first + PHASE_GAP_MS] };
}

export function scheduledAt(start, shard, index) {
  return start + (index * FLEET_SIZE + shard) * 10;
}

async function waitForFleet(run) {
  const deadline = Date.now() + 360000;
  const token = process.env.GH_TOKEN;
  assert.ok(token, "Missing Actions metadata token");
  while (Date.now() < deadline) {
    const url =
      "https://api.github.com/repos/JibrilMohamud/cove/actions/runs/" +
      run.runId +
      "/artifacts?per_page=100";
    const response = await fetch(url, {
      headers: { authorization: "Bearer " + token, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, 200, "Fleet readiness inventory failed");
    const value = await response.json();
    const plan = planFleet(value.artifacts, run.attempt);
    if (plan) {
      assert.ok(plan.phaseStarts[0] - Date.now() >= 10000, "Fleet synchronization too late");
      return plan;
    }
    await pause(10000);
  }
  throw Error("All 16 independent hosted clients did not become ready; no sustained load started");
}

async function prepare() {
  const run = identity();
  const shard = shardNumber();
  mkdirSync(capacityDir, { recursive: true });
  const egress = await egressDigest(run);
  // Confirm this actual runner receives valid storefront HTML before it
  // can join the synchronized cohort. One request per client.
  const probe = await sample();
  save(join(capacityDir, "ready.json"), { ...run, shard, egress, probe });
  console.log(JSON.stringify({ shard, probe }));
  assert.ok(assessPublicSamples([probe], 1).passed, "Client preflight storefront failed");
  appendFileSync(process.env.GITHUB_OUTPUT, "egress=" + egress + "\n");
}

async function waitUntil(target) {
  while (Date.now() < target) await pause(target - Date.now());
}

async function runShard() {
  const run = identity();
  const shard = shardNumber();
  const ready = read(join(capacityDir, "ready.json"));
  assert.equal(ready.shard, shard);
  for (const [key, value] of Object.entries(run)) assert.equal(ready[key], value);
  const plan = await waitForFleet(run);
  assert.equal(plan.members[shard].egress, ready.egress);
  const report = { ...run, shard, egress: ready.egress, plan, phases: [] };
  const persist = () => save(join(capacityDir, "shard.json"), report);
  persist();
  for (const start of plan.phaseStarts) {
    await waitUntil(start - 5000);
    assert.equal(await egressDigest(run), ready.egress, "Client egress changed");
    assert.ok(Date.now() < start, "Client missed synchronized start");
    const pending = [];
    for (let index = 0; index < PER_PHASE; index++) {
      const slot = index * FLEET_SIZE + shard;
      const target = scheduledAt(start, shard, index);
      await waitUntil(target);
      const launchedAtMs = Date.now();
      const delay = launchedAtMs - target;
      pending.push(
        sample(delay).then((row) => ({ ...row, slot, scheduledAtMs: target, launchedAtMs })),
      );
    }
    report.phases.push(await Promise.all(pending));
    persist();
    // Two 20-second phases are separated by 70 seconds of idle time.
    // Each source offers 125 requests per phase, below the 180/60s cap.
    assert.equal(await egressDigest(run), ready.egress, "Client egress changed after phase");
  }
  console.log(JSON.stringify({ shard, offered: report.phases.map((phase) => phase.length) }));
}

export function aggregateFleet(shards, run) {
  assert.equal(shards.length, FLEET_SIZE, "Missing client results");
  const sorted = [...shards].sort((a, b) => a.shard - b.shard);
  const plan = sorted[0].plan;
  assert.ok(Array.isArray(plan?.members) && plan.members.length === FLEET_SIZE);
  assert.ok(plan.members.every((member, index) => member.shard === index));
  assert.equal(new Set(plan.members.map((member) => member.egress)).size, FLEET_SIZE);
  assert.ok(plan.members.every((member) => /^[a-f0-9]{64}$/.test(member.egress)));
  const first = Math.max(...plan.members.map((member) => member.createdAt)) + 45000;
  assert.deepEqual(plan.phaseStarts, [first, first + PHASE_GAP_MS]);
  for (const [index, shard] of sorted.entries()) {
    assert.equal(shard.shard, index);
    for (const [key, value] of Object.entries(run)) assert.equal(shard[key], value);
    assert.equal(shard.egress, plan.members[index].egress);
    assert.deepEqual(shard.plan, plan);
    assert.equal(shard.phases.length, 2);
    for (const phase of shard.phases) assert.equal(phase.length, PER_PHASE);
  }
  return plan.phaseStarts.map((start, phase) => {
    const rows = sorted.flatMap((shard) => {
      return shard.phases[phase].map((row, index) => {
        const slot = index * FLEET_SIZE + shard.shard;
        assert.equal(row.slot, slot);
        assert.equal(row.scheduledAtMs, scheduledAt(start, shard.shard, index));
        assert.equal(row.launchDelayMs, row.launchedAtMs - row.scheduledAtMs);
        assert.ok(Number.isFinite(row.launchDelayMs) && row.launchDelayMs >= 0);
        const valid =
          row.valid === true &&
          row.status === 200 &&
          Number.isFinite(row.ttfbMs) &&
          row.ttfbMs >= 0 &&
          row.htmlContentType === true &&
          Number.isInteger(row.cards) &&
          row.cards > 0;
        return { ...row, valid, shard: shard.shard };
      });
    });
    rows.sort((a, b) => a.slot - b.slot);
    assert.ok(rows.every((row, index) => row.slot === index));
    return { start, ...assessPublicSamples(rows, 2000, { sustained: true }) };
  });
}

export function failedDiagnostics(report) {
  const problems = [];
  for (const cohort of report.cohorts || []) {
    if (!cohort.passed)
      problems.push("concurrency " + cohort.offered + " p75=" + Math.round(cohort.p75Ms) + "ms");
  }
  if (report.cohorts?.length !== 5) problems.push("incomplete concurrency cohorts");
  if (!report.geography?.passed) {
    for (const cohort of report.geography?.cohorts || []) {
      if (cohort.passed) continue;
      if (cohort.status === "INCONCLUSIVE" || !Number.isFinite(cohort.p75Ms)) {
        const observed = (cohort.rows || []).map((r) => r.colo || "unknown").join(", ");
        problems.push(cohort.city + " INCONCLUSIVE, observed ingress " + (observed || "none"));
      } else problems.push(cohort.city + " p75=" + Math.round(cohort.p75Ms) + "ms");
    }
    if (!report.geography?.cohorts?.length) problems.push("geographic evidence unavailable");
  }
  if (!report.browser?.passed) problems.push("browser evidence failed");
  return problems;
}

function aggregate() {
  const run = identity();
  const report = read(reportPath);
  report.passed = false;
  try {
    for (const [key, value] of Object.entries(run)) assert.equal(report[key], value);
    assert.equal(report.origin, origin);
    assert.deepEqual(report.policy, RELEASE_PERFORMANCE_POLICY);
    const root = "artifacts/capacity-fleet";
    const prefix = "cove-capacity-result-" + run.attempt + "-";
    report.failedDiagnostics = failedDiagnostics(report);
    assert.ok(
      existsSync(root),
      "Sustained evidence unavailable; " +
        (report.failedDiagnostics.join("; ") || "no capacity receipts were downloaded"),
    );
    const names = readdirSync(root).filter((name) => name.startsWith(prefix));
    const shards = names.map((name) => read(join(root, name, "shard.json")));
    report.sustained = aggregateFleet(shards, run);
    report.passed =
      report.diagnosticsPassed === true &&
      report.cohorts.length === 5 &&
      report.cohorts.every((cohort) => cohort.passed) &&
      report.geography?.passed === true &&
      report.browser?.passed === true &&
      report.sustained.length === 2 &&
      report.sustained.every((phase) => phase.passed);
    const failures = [
      ...report.failedDiagnostics,
      ...report.sustained.flatMap((phase, index) =>
        phase.passed ? [] : ["sustained phase " + (index + 1) + " failed"],
      ),
    ];
    report.problem = report.passed
      ? null
      : failures.join("; ") || "One or more strict production acceptance gates failed";
  } catch (error) {
    report.problem = String(error.message).slice(0, 700);
  } finally {
    save(reportPath, report);
  }
  console.log(
    JSON.stringify({
      passed: report.passed,
      problem: report.problem,
      sustained: report.sustained.map(({ rows, ...metrics }) => metrics),
    }),
  );
  if (!report.passed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  if (mode === "ready") await prepare();
  else if (mode === "run") await runShard();
  else if (mode === "aggregate") aggregate();
  else throw Error("Expected ready, run or aggregate");
}
