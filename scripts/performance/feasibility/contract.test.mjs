import { hostname, preflight } from "./endpoint.mjs";
import { geography } from "./geography.mjs";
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
    save(
      "routes",
      ["ORD", "LAX", "IAD", "DFW"].flatMap((colo) => {
        const r = { id: colo, client: colo, requested: colo, colo, ip: 4, ok: true, version: "v" };
        return [r, { ...r, id: colo + "check", confirming: colo, selected: true }];
      }),
    );
    const geo = Array.from({ length: 14 }, (_, round) =>
      arms.map((arm) => ({
        round,
        arm,
        id: arm + round,
        anchor: "a" + round,
        probes: ["ORD", "LAX", "IAD", "DFW"].map((colo) => ({
          ...row(arm),
          client: colo,
          colo,
          requested: colo,
          source: colo,
          ip: 4,
          id: arm + round + colo,
        })),
      })),
    ).flat();
    save("geo", geo);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    // Matching client labels alone are insufficient for the ORD gate.
    for (let i = 0; i < 3; i++) geo[i * 4].probes[0].colo = "CMH";
    save("geo", geo);
    assert.equal(run().status, 1);
    const unpaired = JSON.parse(readFileSync(cwd + "/results/report.json"));
    assert.equal(unpaired.regions.ORD.matchedRounds, 11);
    assert.equal(unpaired.regions.LAX.matchedRounds, 14);
    for (let i = 0; i < 3; i++) geo[i * 4].probes[0].colo = "ORD";
    geo[0].probes[0].id = geo[1].probes[0].id;
    save("geo", geo);
    assert.equal(run().status, 1);
    geo[0].probes[0].id = "new";
    geo[0].probes.pop();
    save("geo", geo);
    assert.equal(run().status, 1);
    assert.equal(JSON.parse(readFileSync(cwd + "/results/report.json")).pass, false);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("derive the run endpoint from the QA account, reject host injection", () => {
  const host = (suffix) => hostname("49704710331", "1", suffix);
  assert.equal(host("cove-qa-reads"), "cove-shelf-qa-49704710331-a1.cove-qa-reads.workers.dev");
  assert.equal(host("renamed"), "cove-shelf-qa-49704710331-a1.renamed.workers.dev");
  for (const bad of ["", "a.b", "foo/bar", "name@other", "-bad", undefined])
    assert.throws(() => host(bad));
});
test("preflight keeps sanitized failures and verifies both suppression transitions", async () => {
  let allowed = 1;
  const records = [];
  const options = {
    proof,
    wait: async () => {},
    record: (row) => records.push(row),
    update: (a) => {
      allowed = a;
    },
    get: async (arm) => {
      if (!records.length)
        throw Object.assign(Error("secret URL"), { cause: { code: "ENOTFOUND" } });
      if (records.length === 1) return new Response("other page");
      const r = await get(arm, { QA: QA(allowed) });
      r.headers.set("cf-ray", "0123456789abcdef-IAD");
      return r;
    },
  };
  await preflight(options);
  assert.equal(records[0].error, "ENOTFOUND");
  assert.equal(records[1].body, false);
  assert.ok(!JSON.stringify(records).includes("secret URL"));
  assert.equal(records.filter((x) => x.ok).length, 8);
  assert.equal(records.filter((x) => !x.allowed && x.ok).length, 2);
  await assert.rejects(
    preflight({
      ...options,
      get: (arm) => (allowed ? options.get(arm) : new Response(null, { status: 503 })),
    }),
    /authority preflight failed/,
  );
});
async function simulate(route, failedSlot) {
  const clients = new Map(),
    saved = {};
  let n = 0,
    slots = 0;
  const headers = {};
  for (const a of arms) headers[a] = Object.fromEntries((await get(a, { QA: QA() })).headers);
  const send = async (locations, path, ip) => {
    const discovery = Array.isArray(locations);
    const source = discovery ? { city: locations[0].city, ip } : clients.get(locations);
    assert.equal(ip, source.ip);
    const id = "measurement" + ++n;
    if (discovery) clients.set(id, source);
    const timed = !discovery && source.checked;
    if (!discovery) source.checked = true;
    const colo = route(source.city, ip, timed);
    const arm = path.split("/").pop();
    return {
      id,
      results: [
        {
          probe: { city: source.city, country: "US", network: "qa", asn: 1 },
          result: {
            headers: { ...headers[arm], "cf-ray": String(n).padStart(16, "0") + "-" + colo },
            statusCode: timed && ++slots === failedSlot ? 503 : 200,
            status: "finished",
            timings: { total: 160, firstByte: 80, download: 10 },
          },
        },
      ],
    };
  };
  const run = geography({ ...proof, key: "test" }, (k, v) => (saved[k] = v), send, {
    inventory: [{ country: "US", city: "Milwaukee" }],
    wait: async () => {},
  });
  return { saved, run };
}
const cities = { "Los Angeles": "LAX", Dallas: "DFW", Ashburn: "IAD" };
test("retain three completed regions when Chicago keeps reaching CMH or ATL", async () => {
  const { saved, run } = await simulate((city, ip) => cities[city] || (ip === 4 ? "CMH" : "ATL"));
  await assert.rejects(run, /No confirmed ingress for ORD/);
  assert.equal(saved.routes.length, 24);
  assert.equal(saved.geo.length, 56);
  assert.ok(
    saved.geo.every(
      (e) => e.probes.length === 3 && e.probes.every((p) => p.requested === p.colo && p.ok),
    ),
  );
});
test("use a confirmed nearby IPv6 probe without relabeling any ingress", async () => {
  const { saved, run } = await simulate(
    (city, ip) => cities[city] || (city === "Milwaukee" && ip === 6 ? "ORD" : "CMH"),
  );
  await run;
  const samples = saved.geo.flatMap((e) => e.probes);
  assert.equal(samples.length, 224);
  assert.ok(samples.every((p) => p.ok && p.requested === p.colo && p.ttfb === 150));
  assert.equal(samples.filter((p) => p.ip === 6 && p.colo === "ORD").length, 56);
});
test("reject an unstable route before timing and preserve timed errors without replacement", async () => {
  let seen = 0;
  const { saved, run } = await simulate(
    (city) => cities[city] || (++seen === 2 ? "CMH" : "ORD"),
    20,
  );
  await assert.rejects(run, /failed geographic/);
  assert.ok(saved.routes.some((x) => x.confirming && x.colo === "CMH" && !x.selected));
  const samples = saved.geo.flatMap((e) => e.probes);
  assert.equal(samples.length, 224);
  assert.equal(samples.filter((p) => !p.ok).length, 1);
});
