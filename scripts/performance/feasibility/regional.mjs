import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { arms, receipt, summary } from "./measure.mjs";
import { colos } from "../query-placement.mjs";

const exec = promisify(execFile);
const hash = (value) => createHash("sha256").update(value).digest("hex");
const validNumber = (value) => Number.isFinite(value) && value >= 0;
const expected = (mode) => (mode === "qualify" ? 32 : 56);
const schema = "cove.regional-https.v1";

export function fleet(config) {
  assert.ok(Array.isArray(config) && config.length === 4, "Four regional hosts are required");
  const sorted = [...config].sort((a, b) => a.colo.localeCompare(b.colo));
  assert.deepEqual(
    sorted.map((x) => x.colo),
    [...colos].sort(),
  );
  for (const x of sorted) {
    assert.match(x.host, /^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$/);
    assert.match(x.user, /^[a-z_][a-z0-9_-]{0,31}$/);
    assert.ok(Number.isInteger(x.port) && x.port >= 1 && x.port <= 65535);
    assert.ok([4, 6].includes(x.family));
    assert.match(x.hostKey, /^ssh-ed25519 [A-Za-z0-9+/]+={0,2}$/);
    assert.ok(
      typeof x.privateKey === "string" &&
        x.privateKey.length >= 40 &&
        x.privateKey.length <= 16384 &&
        !x.privateKey.includes("\0"),
      "Invalid regional SSH credential format",
    );
  }
  assert.equal(new Set(sorted.map((x) => x.host)).size, 4, "Hosts must be distinct");
  assert.equal(new Set(sorted.map((x) => x.hostKey)).size, 4, "Host keys must be distinct");
  const identities = sorted.map(({ colo, host, user, port, family, hostKey }) => ({
    colo,
    identity: hash(JSON.stringify([host, user, port, family, hostKey])),
  }));
  return { sorted, identities, digest: hash(JSON.stringify(identities)) };
}

export function reviewRegional(evidence, proof, mode, identities) {
  const failures = [],
    gaps = [],
    regions = {},
    seen = new Set();
  const all = [];
  if (
    evidence?.schema !== schema ||
    evidence?.sha !== proof.sha ||
    evidence?.version !== proof.version ||
    evidence?.mode !== mode ||
    !Array.isArray(evidence?.agents)
  )
    return { outcome: "INCONCLUSIVE", failures, gaps: ["invalid regional envelope"], regions };
  if (
    !Array.isArray(identities) ||
    identities.length !== 4 ||
    new Set(identities.map((x) => x.identity)).size !== 4 ||
    evidence.fleet !== hash(JSON.stringify(identities))
  )
    gaps.push("invalid fleet identity receipt");
  if (evidence.agents.length !== 4) gaps.push("missing or extra agents");
  for (const colo of colos) {
    const matches = evidence.agents.filter((x) => x.colo === colo);
    if (matches.length !== 1) {
      gaps.push(colo + ": agent missing or duplicated");
      continue;
    }
    const agent = matches[0];
    const identity = identities.find((x) => x.colo === colo)?.identity;
    if (!identity || agent.identity !== identity) gaps.push(colo + ": agent identity mismatch");
    const rows = Array.isArray(agent.rows) ? agent.rows : [];
    if (agent.error || rows.length !== expected(mode))
      gaps.push(colo + ": incomplete observations");
    if (rows.length > expected(mode)) gaps.push(colo + ": unexpected extra observations");
    let previousAt = 0;
    for (const [i, raw] of rows.entries()) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        gaps.push(colo + ": malformed observation");
        continue;
      }
      const round = Math.floor(i / 4);
      const arm = arms[(round + (i % 4)) % 4];
      if (
        raw.round !== round ||
        raw.position !== i % 4 ||
        raw.arm !== arm ||
        raw.window !== Number(mode === "qualify" && i >= 16) ||
        !Number.isSafeInteger(raw.at) ||
        raw.at < previousAt ||
        (mode === "qualify" && i === 16 && raw.at - previousAt < 60000)
      )
        gaps.push(colo + ": invalid observation order or window");
      previousAt = raw.at;
      if (!raw.status) {
        gaps.push(colo + ": transport or measurement gap");
        continue;
      }
      let info;
      try {
        info = receipt(raw.headers || {}, arm, proof);
      } catch {
        failures.push(colo + ": malformed HTTP receipt");
        continue;
      }
      const ok =
        raw.status === 200 &&
        info.valid &&
        raw.complete === true &&
        raw.bytes === proof.bytes &&
        raw.digest === proof.digest &&
        !raw.error &&
        validNumber(raw.ttfb);
      if (!ok) failures.push(colo + ": HTTP, body, or authority proof violation");
      if (!info.ray || seen.has(info.ray)) gaps.push(colo + ": absent or repeated Ray ID");
      else seen.add(info.ray);
      if (info.colo !== colo) gaps.push(colo + ": wrong ingress " + (info.colo || "unknown"));
      all.push({ ...info, arm, requested: colo, ttfb: raw.ttfb, ok });
    }
    const observed = all.filter((r) => r.requested === colo);
    for (const arm of arms) {
      const cohort = observed.filter((r) => r.arm === arm);
      if (cohort.length && !summary(cohort).pass)
        failures.push(colo + ": " + arm + " latency or correctness");
    }
    regions[colo] = {
      count: rows.length,
      matched: observed.filter((r) => r.colo === colo && r.ok).length,
      observed: [...new Set(observed.map((r) => r.colo))],
      arms: Object.fromEntries(
        arms.map((arm) => [arm, summary(observed.filter((r) => r.arm === arm))]),
      ),
    };
  }
  return {
    outcome: failures.length ? "FAIL" : gaps.length ? "INCONCLUSIVE" : "PASS",
    failures,
    gaps,
    regions,
    all,
  };
}

async function invoke(agent, proof, mode, source) {
  const dir = await mkdtemp(join(tmpdir(), "cove-regional-"));
  let stdout = "",
    error;
  try {
    const key = join(dir, "key"),
      known = join(dir, "known_hosts");
    await writeFile(key, agent.privateKey.trimEnd() + "\n", { mode: 0o600 });
    // Ask OpenSSH to parse the credential rather than embedding key delimiters.
    await exec("ssh-keygen", ["-y", "-P", "", "-f", key], { timeout: 5000 });
    const host = agent.port === 22 ? agent.host : "[" + agent.host + "]:" + agent.port;
    await writeFile(known, host + " " + agent.hostKey + "\n", { mode: 0o600 });
    const payload = {
      host: proof.host,
      key: proof.key,
      bytes: proof.bytes,
    };
    const program =
      source +
      "\nawait run(" +
      JSON.stringify(payload) +
      ", " +
      agent.family +
      ", " +
      JSON.stringify(mode) +
      ");\n";
    // execFile never invokes a local shell. The remote command is constant.
    const child = execFile(
      "ssh",
      [
        "-F",
        "/dev/null",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "UserKnownHostsFile=" + known,
        "-o",
        "GlobalKnownHostsFile=/dev/null",
        "-o",
        "IdentitiesOnly=yes",
        "-o",
        "ForwardAgent=no",
        "-o",
        "ClearAllForwardings=yes",
        "-o",
        "ConnectTimeout=10",
        "-o",
        "ServerAliveInterval=10",
        "-o",
        "ServerAliveCountMax=2",
        "-i",
        key,
        "-p",
        String(agent.port),
        agent.user + "@" + agent.host,
        "node --input-type=module",
      ],
      { timeout: mode === "check" ? 20000 : 380000, maxBuffer: 2 * 1024 * 1024, encoding: "utf8" },
    );
    const result = await new Promise((resolve) => {
      let output = "";
      child.stdout.on("data", (data) => {
        output += data;
      });
      child.stderr.resume();
      child.on("error", () => resolve({ stdout: output, error: "ssh-error" }));
      child.on("close", (code) =>
        resolve({ stdout: output, error: code === 0 ? undefined : "ssh-exit" }),
      );
      child.stdin.on("error", () => {});
      child.stdin.end(program);
    });
    stdout = result.stdout;
    error = result.error;
  } catch {
    error = "agent-unavailable";
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const rows = [];
  for (const line of stdout.split("\n").filter(Boolean)) {
    try {
      const row = JSON.parse(line);
      if (!row || typeof row !== "object" || Array.isArray(row)) throw Error("invalid");
      rows.push(row);
    } catch {
      error = "invalid-agent-output";
    }
  }
  return { rows, error };
}

async function admit(config) {
  const id = process.env.QUALIFICATION_RUN;
  assert.match(id || "", /^\d{8,15}$/);
  assert.ok(id !== process.env.GITHUB_RUN_ID);
  const root = "repos/JibrilMohamud/cove/actions/runs/" + id;
  const { stdout } = await exec("gh", ["api", root], { maxBuffer: 1024 * 1024 });
  const run = JSON.parse(stdout);
  assert.equal(run.path, ".github/workflows/storefront-feasibility.yml");
  assert.equal(run.head_sha, process.env.GITHUB_SHA);
  assert.equal(run.head_branch, "main");
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.conclusion, "success");
  const age = Date.now() - Date.parse(run.created_at);
  assert.ok(age >= 0 && age < 86400000, "Qualification must be less than 24 hours old");
  assert.ok(Number.isInteger(run.run_attempt) && run.run_attempt > 0);
  const dir = await mkdtemp(join(tmpdir(), "cove-qualification-"));
  try {
    await exec(
      "gh",
      [
        "run",
        "download",
        id,
        "--repo",
        "JibrilMohamud/cove",
        "--name",
        "shelf-" + run.run_attempt + "-report",
        "--dir",
        dir,
      ],
      { timeout: 60000 },
    );
    const proof = JSON.parse(await readFile(join(dir, "setup.json"), "utf8"));
    const evidence = JSON.parse(await readFile(join(dir, "regional.json"), "utf8"));
    assert.equal(proof.sha, run.head_sha);
    assert.equal(proof.suppressionVerified, true);
    const report = JSON.parse(await readFile(join(dir, "report.json"), "utf8"));
    assert.equal(report.mode, "qualify");
    assert.equal(report.outcome, "PASS");
    assert.equal(evidence.fleet, config.digest);
    assert.equal(reviewRegional(evidence, proof, "qualify", config.identities).outcome, "PASS");
    const { appendFile } = await import("node:fs/promises");
    await appendFile(process.env.GITHUB_OUTPUT, "fleet=" + config.digest + "\n");
    console.log("Qualified exact reviewed source and four unchanged regional host identities");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function checkFleet() {
  await mkdir("results", { recursive: true });
  const audit = { sha: process.env.GITHUB_SHA, outcome: "INCONCLUSIVE", gaps: [] };
  const save = () => writeFile("results/fleet-check.json", JSON.stringify(audit));
  await save();
  let config;
  try {
    config = fleet(JSON.parse(process.env.REGIONAL_CONFIG || "null"));
  } catch {
    audit.gaps.push("COVE_GEO_SSH_CONFIG missing or invalid");
    await save();
    throw Error(audit.gaps[0]);
  }
  const source = await readFile(new URL("./regional-agent.mjs", import.meta.url), "utf8");
  audit.fleet = config.digest;
  audit.identities = config.identities;
  audit.hosts = await Promise.all(
    config.sorted.map(async (agent) => {
      const result = await invoke(agent, {}, "check", source);
      const major = result.rows[0]?.nodeMajor;
      return {
        colo: agent.colo,
        ok: !result.error && result.rows.length === 1 && Number.isInteger(major) && major >= 22,
        nodeMajor: Number.isInteger(major) ? major : null,
      };
    }),
  );
  for (const host of audit.hosts)
    if (!host.ok) audit.gaps.push(host.colo + ": pinned SSH or Node 22+ check failed");
  audit.outcome = audit.gaps.length ? "INCONCLUSIVE" : "PASS";
  await save();
  console.log(JSON.stringify(audit));
  assert.equal(audit.outcome, "PASS");
  const { appendFile } = await import("node:fs/promises");
  await appendFile(process.env.GITHUB_OUTPUT, "fleet=" + config.digest + "\n");
}

async function main() {
  const mode = process.argv[2];
  if (mode === "check") return checkFleet();
  let config;
  try {
    config = fleet(JSON.parse(process.env.REGIONAL_CONFIG || "null"));
  } catch {
    throw Error("Regional host configuration missing or invalid; no credential details logged");
  }
  if (mode === "admit") {
    try {
      await admit(config);
    } catch {
      await writeFile(
        "results/admission.json",
        JSON.stringify({ sha: process.env.GITHUB_SHA, outcome: "INCONCLUSIVE" }),
      );
      throw Error("No valid recent qualification for this source and fleet");
    }
    return;
  }
  assert.ok(["qualify", "campaign"].includes(mode));
  assert.equal(config.digest, process.env.QUALIFIED_FLEET);
  const proof = JSON.parse(process.env.PROOF);
  assert.equal(proof.sha, process.env.GITHUB_SHA);
  assert.ok(Number.isSafeInteger(proof.expiresAt) && proof.expiresAt - Date.now() > 480000);
  assert.match(proof.key, /^[a-f0-9]{48}$/);
  assert.match(proof.host, /^cove-shelf-qa-\d{8,15}-a\d+\.[a-z0-9-]+\.workers\.dev$/);
  assert.ok(Number.isSafeInteger(proof.bytes) && proof.bytes > 0);
  const source = await readFile(new URL("./regional-agent.mjs", import.meta.url), "utf8");
  const evidence = {
    schema,
    mode,
    sha: proof.sha,
    version: proof.version,
    fleet: config.digest,
    identities: config.identities,
    agents: [],
  };
  await mkdir("results", { recursive: true });
  const save = () => writeFile("results/regional.json", JSON.stringify(evidence));
  await save();
  let pending = Promise.resolve();
  await Promise.all(
    config.sorted.map(async (agent) => {
      const result = await invoke(agent, proof, mode, source);
      evidence.agents.push({
        colo: agent.colo,
        identity: config.identities.find((x) => x.colo === agent.colo).identity,
        ...result,
      });
      pending = pending.then(save);
      await pending;
    }),
  );
  const result = reviewRegional(evidence, proof, mode, config.identities);
  console.log(JSON.stringify({ ...result, all: undefined }, null, 2));
  assert.equal(result.outcome, "PASS");
  if (mode === "campaign") {
    const start = Date.now() + 150000;
    assert.ok(proof.expiresAt > start + 60000, "Insufficient QA fixture lifetime for capacity");
    await writeFile(
      "results/schedule.json",
      JSON.stringify({ start, version: proof.version, sha: proof.sha }),
    );
    const { appendFile } = await import("node:fs/promises");
    await appendFile(process.env.GITHUB_OUTPUT, "start=" + start + "\n");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
