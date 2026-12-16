import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash } from "node:crypto";
import { arms } from "./measure.mjs";
import { reviewRegional, fleet } from "./regional.mjs";
import { campaignReport } from "./regional-report.mjs";

const colos = ["ORD", "LAX", "DFW", "IAD"];
const proof = {
  sha: "reviewed",
  version: "version",
  digest: "digest",
  bytes: 128,
  suppressionVerified: true,
};
const identities = colos.map((colo) => ({ colo, identity: colo + "-host" }));

const preflight = {
  sha: proof.sha,
  version: proof.version,
  probes: [
    ["static", true],
    ["prepared", true],
    ["authority", true],
    ["full", true],
    ["authority", false],
    ["full", false],
    ["authority", true],
    ["full", true],
  ].map(([arm, allowed]) => ({ arm, allowed, ok: true })),
};
const fleetCheck = {
  sha: proof.sha,
  outcome: "PASS",
  identities,
  fleet: createHash("sha256").update(JSON.stringify(identities)).digest("hex"),
};

function fixture(mode = "qualify") {
  let ray = 0;
  return {
    schema: "cove.regional-https.v1",
    mode,
    sha: proof.sha,
    version: proof.version,
    identities,
    fleet: createHash("sha256").update(JSON.stringify(identities)).digest("hex"),
    agents: identities.map(({ colo, identity }) => ({
      colo,
      identity,
      rows: Array.from({ length: mode === "qualify" ? 32 : 56 }, (_, i) => {
        const round = Math.floor(i / 4);
        const arm = arms[(round + (i % 4)) % 4];
        const primary = Number(arm === "authority" || arm === "full");
        return {
          arm,
          round,
          position: i % 4,
          window: Number(mode === "qualify" && i >= 16),
          at: 1000 + i * 100 + (mode === "qualify" && i >= 16 ? 60000 : 0),
          ttfb: 100,
          status: 200,
          complete: true,
          bytes: proof.bytes,
          digest: proof.digest,
          headers: {
            "cf-ray": (++ray).toString(16).padStart(16, "0") + "-" + colo,
            "x-cove-proof": [
              proof.version,
              arm,
              1,
              primary,
              primary,
              primary,
              primary,
              proof.digest,
            ].join(","),
            "content-type": "text/html",
            "cache-control": "no-store",
          },
        };
      }),
    })),
  };
}

test("qualify all four independent regions across separated windows", () => {
  const result = reviewRegional(fixture(), proof, "qualify", identities);
  assert.equal(result.outcome, "PASS");
  assert.equal(result.all.length, 128);
  assert.equal(result.regions.ORD.matched, 32);
});

test("wrong ingress is inconclusive without hiding slow or failed HTTP", () => {
  const input = fixture();
  const row = input.agents[0].rows[0];
  row.headers["cf-ray"] = row.headers["cf-ray"].replace("ORD", "CMH");
  assert.equal(reviewRegional(input, proof, "qualify", identities).outcome, "INCONCLUSIVE");
  row.ttfb = 1500;
  assert.equal(reviewRegional(input, proof, "qualify", identities).outcome, "FAIL");
  row.ttfb = 100;
  row.status = 503;
  assert.equal(reviewRegional(input, proof, "qualify", identities).outcome, "FAIL");
});

test("missing, transport, duplicate, stale, and shifted-window evidence never qualify", () => {
  for (const mutate of [
    (x) => x.agents.pop(),
    (x) => x.agents[0].rows.pop(),
    (x) => {
      x.agents[0].rows[0] = { arm: "static", error: "ETIMEDOUT" };
    },
    (x) => {
      x.agents[0].rows[1].headers["cf-ray"] = x.agents[0].rows[0].headers["cf-ray"];
    },
    (x) => {
      x.agents[0].identity = "other";
    },
    (x) => {
      x.agents[0].rows[16].at -= 59000;
    },
    (x) => {
      x.sha = "old";
    },
  ]) {
    const input = fixture();
    mutate(input);
    assert.equal(reviewRegional(input, proof, "qualify", identities).outcome, "INCONCLUSIVE");
  }
});

test("body, Worker version and authority violations are actual failures", () => {
  for (const mutate of [
    (r) => {
      r.digest = "other";
    },
    (r) => {
      r.headers["x-cove-proof"] = r.headers["x-cove-proof"].replace("version", "other");
    },
    (r) => {
      r.headers["x-cove-proof"] = r.headers["x-cove-proof"].replace(",1,1,1,1,1,", ",1,0,0,0,0,");
    },
  ]) {
    const input = fixture();
    mutate(input.agents[0].rows[2]);
    assert.equal(reviewRegional(input, proof, "qualify", identities).outcome, "FAIL");
  }
});

test("full campaign requires capacity and geography; qualification is not production certification", () => {
  const args = {
    proof,
    preflight,
    fleetCheck,
    sha: proof.sha,
    regional: fixture(),
    runners: [],
    mode: "qualify",
  };
  const qualified = campaignReport(args);
  assert.equal(qualified.outcome, "PASS");
  assert.equal(qualified.productionCertified, false);
  const regional = fixture("campaign");
  assert.equal(campaignReport({ ...args, regional, mode: "campaign" }).outcome, "INCONCLUSIVE");
  regional.agents[0].rows[0].status = 503;
  assert.equal(campaignReport({ ...args, regional, mode: "campaign" }).outcome, "FAIL");
  assert.equal(campaignReport({ ...args, proof: null }).outcome, "INCONCLUSIVE");
});

test("fleet rejects repeated endpoints and repeated host keys", () => {
  const config = colos.map((colo, i) => ({
    colo,
    host: "host" + i + ".example.invalid",
    port: 22,
    user: "probe",
    family: 4,
    hostKey: "ssh-ed25519 AAA" + i,
    privateKey: "fixture-only-not-an-ssh-credential".repeat(2),
  }));
  const good = fleet(config);
  assert.equal(good.identities.length, 4);
  assert.equal(fleet([...config].reverse()).digest, good.digest);
  assert.throws(() => fleet(config.map((x) => ({ ...x, host: config[0].host }))));
  assert.throws(() => fleet(config.map((x) => ({ ...x, hostKey: config[0].hostKey }))));
});

test("complete sustained evidence passes; missed dispatch is inconclusive, HTTP failure is not", () => {
  const start = 1000000;
  let ray = 5000;
  const row = (arm) => ({
    arm,
    status: 200,
    ok: true,
    version: proof.version,
    ttfb: 100,
    ray: (++ray).toString(16).padStart(16, "0") + "-IAD",
    primary: arm === "authority" || arm === "full",
  });
  const runners = Array.from({ length: 4 }, (_, runner) => ({
    runner,
    comparison: arms.flatMap((arm) =>
      Array.from({ length: 12 }, (_, i) => ({
        ...row(arm),
        warm: i % 2 === 1,
        responseOk: true,
      })),
    ),
    phases: [0, 1].map((phase) =>
      Array.from({ length: 500 }, (_, i) => {
        const slot = i * 4 + runner;
        return {
          ...row("full"),
          phase,
          shard: runner,
          slot,
          at: start + phase * 30000 + slot * 10,
          lag: 0,
          scheduledTtfb: 100,
        };
      }),
    ),
  }));
  const args = {
    proof,
    preflight,
    fleetCheck,
    regional: fixture("campaign"),
    schedule: { start, sha: proof.sha, version: proof.version },
    runners,
    mode: "campaign",
    sha: proof.sha,
  };
  assert.equal(campaignReport(args).outcome, "PASS");
  const first = runners[0].phases[0][0];
  runners[0].phases[0][0] = { phase: 0, slot: 0, shard: 0, ok: false, error: "missed" };
  assert.equal(campaignReport(args).outcome, "INCONCLUSIVE");
  runners[0].phases[0][0] = { ...first, status: 503, ok: false };
  assert.equal(campaignReport(args).outcome, "FAIL");
});

test("setup-only success cannot qualify and setup evidence distinguishes delivery from failure", () => {
  const args = { proof, preflight, sha: proof.sha, mode: "setup-check" };
  assert.equal(campaignReport(args).outcome, "PASS");
  assert.equal(campaignReport(args).productionCertified, false);
  assert.equal(campaignReport({ ...args, mode: "qualify" }).outcome, "INCONCLUSIVE");
  const audit = (deliveryGap) => ({
    ...preflight,
    probes: [{ arm: "authority", ok: false, deliveryGap }],
  });
  assert.equal(
    campaignReport({ ...args, proof: null, preflight: audit(true) }).outcome,
    "INCONCLUSIVE",
  );
  assert.equal(campaignReport({ ...args, proof: null, preflight: audit(false) }).outcome, "FAIL");
});
