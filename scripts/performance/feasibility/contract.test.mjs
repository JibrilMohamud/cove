import { test } from "node:test";
import assert from "node:assert/strict";
import { compile, worker, hash } from "./build.mjs";
import { arms, receipt, phasePass } from "./measure.mjs";
const proof = await compile();
proof.version = "00000000-0000-4000-b000-000000000001";
const app = (await worker()).default;
const env = {
  VERSION: { id: proof.version },
  EXPIRES: String(Date.now() + 60000),
  KEY: "test",
  DIGEST: proof.digest,
};
const get = (arm, more = {}, headers = {}) =>
  app.fetch(new Request("https://example.invalid/test/" + arm, { headers }), { ...env, ...more });
let calls = 0;
const QA = (allowed = 1, generation = proof.generation, primary = true) => ({
  withSession(mode) {
    assert.equal(mode, "first-primary");
    return {
      prepare(sql) {
        assert.equal(sql, "SELECT generation, allowed FROM shelf WHERE market = ?");
        return {
          bind(country) {
            assert.equal(country, "US");
            return {
              async all() {
                calls++;
                return {
                  success: true,
                  results: [{ generation, allowed }],
                  meta: {
                    served_by_primary: primary,
                    rows_read: 1,
                    rows_written: 0,
                    duration: 0.2,
                  },
                };
              },
            };
          },
        };
      },
    };
  },
});
test("same native HTML on all four paths, zero or one binding", async () => {
  for (const arm of arms) {
    calls = 0;
    const r = await get(arm, { QA: QA() });
    assert.equal(r.status, 200);
    assert.equal(hash(await r.text()), proof.digest);
    assert.equal(calls, Number(arm === "full" || arm === "authority"));
    const h = { ...Object.fromEntries(r.headers), "cf-ray": "0123456789abcdef-ORD" };
    assert.ok(receipt(h, arm, proof).valid);
    assert.ok(!receipt(h, arm, { ...proof, version: "other" }).valid);
    assert.ok(!receipt(h, arm === "static" ? "prepared" : "static", proof).valid);
  }
});
test("no authority fallback on suppression, mismatch, replica, missing DB or overload", async () => {
  for (const arm of ["authority", "full"]) {
    for (const db of [
      QA(0),
      QA(1, "stale"),
      QA(1, proof.generation, false),
      undefined,
      {
        withSession() {
          throw Error("overloaded");
        },
      },
    ]) {
      const r = await get(arm, { QA: db });
      assert.equal(r.status, 503);
      assert.equal(await r.text(), "");
    }
  }
});
test("no authenticated, expired, or unversioned access", async () => {
  for (const more of [{ VERSION: null }, { EXPIRES: "0" }, { KEY: "other" }])
    assert.equal((await get("prepared", more)).status, 404);
  assert.equal((await get("prepared", {}, { cookie: "a=b" })).status, 404);
  assert.equal((await get("prepared?preview=1")).status, 404);
});
test("sustained evidence rejects drops, duplicates, late arrivals and long tails", () => {
  const rows = Array.from({ length: 2000 }, (_, slot) => ({
    phase: 0,
    shard: slot % 4,
    slot,
    at: slot * 10,
    arm: "full",
    primary: true,
    lag: 0,
    ttfb: 100,
    scheduledTtfb: 100,
    ok: true,
  }));
  const pass = (r) => phasePass(r, 0, 0);
  assert.ok(pass(rows));
  assert.ok(!pass(rows.slice(1)));
  for (const diff of [
    { ok: false },
    { slot: 1 },
    { lag: 101, scheduledTtfb: 201 },
    { ttfb: 1500, scheduledTtfb: 1500 },
    { primary: false },
  ])
    assert.ok(!pass([{ ...rows[0], ...diff }, ...rows.slice(1)]));
  for (const [n, ms] of [
    [101, 600],
    [21, 800],
  ])
    assert.ok(!pass(rows.map((r, i) => (i < n ? { ...r, ttfb: ms, scheduledTtfb: ms } : r))));
});

test("complete campaign report, then reject a missing geographic response", async () => {
  const { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { spawnSync } = await import("node:child_process");
  const { fileURLToPath } = await import("node:url");
  const cwd = mkdtempSync(tmpdir() + "/shelf-");
  try {
    mkdirSync(cwd + "/results");
    const save = (name, value) =>
      writeFileSync(cwd + "/results/" + name + ".json", JSON.stringify(value));
    const run = () =>
      spawnSync(
        process.execPath,
        [fileURLToPath(new URL("./campaign.mjs", import.meta.url)), "report"],
        { cwd, env: { GITHUB_SHA: "test" }, encoding: "utf8" },
      );
    save("setup", { sha: "test", version: "v", start: 0, suppressionVerified: true });
    let ray = 0;
    const row = (arm) => ({
      arm,
      ok: true,
      version: "v",
      ray: ++ray,
      ttfb: 100,
      primary: arm === "full" || arm === "authority",
    });
    for (let shard = 0; shard < 4; shard++) {
      save("runner" + shard, {
        comparison: arms.flatMap((a) =>
          Array.from({ length: 12 }, (_, i) => ({ ...row(a), warm: i % 2 === 1 })),
        ),
        phases: [0, 1].map((phase) =>
          Array.from({ length: 500 }, (_, i) => {
            const slot = i * 4 + shard;
            return {
              ...row("full"),
              phase,
              slot,
              shard,
              at: phase * 30000 + slot * 10,
              lag: 0,
              scheduledTtfb: 100,
            };
          }),
        ),
      });
    }
    const geo = Array.from({ length: 14 }, (_, round) =>
      arms.map((arm) => ({
        round,
        arm,
        id: arm + round,
        anchor: "a" + round,
        probes: ["ORD", "LAX", "IAD", "DFW"].map((colo) => ({ ...row(arm), client: colo, colo })),
      })),
    ).flat();
    save("geo", geo);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    geo[0].probes.pop();
    save("geo", geo);
    assert.equal(run().status, 1);
    assert.equal(JSON.parse(readFileSync(cwd + "/results/report.json")).pass, false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
