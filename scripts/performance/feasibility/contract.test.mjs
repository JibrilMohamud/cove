import { hostname, preflight } from "./endpoint.mjs";
import { geography, geographicEvidence, geographicBudget } from "./geography.mjs";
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
        runner: shard,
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
    const geo = ["ORD", "LAX", "IAD", "DFW"].flatMap((colo) =>
      Array.from({ length: 14 }, (_, round) => ({
        requested: colo,
        round,
        ip: 4,
        reuse: null,
        probes: arms.map((_, j) => ({
          ...row(arms[(round + j) % 4]),
          client: colo,
          colo,
          source: j === 0 ? null : colo + round + "-0",
          id: colo + round + "-" + j,
        })),
      })),
    );
    save("geo", geo);
    const result = run();
    assert.equal(result.status, 0, result.stderr);
    // A real route mismatch cannot count as a matched regional rotation.
    const original = structuredClone(geo);
    for (let i = 0; i < 3; i++) {
      geo[i].probes[3].colo = "CMH";
    }
    save("geo", geo);
    assert.equal(run().status, 1);
    const unpaired = JSON.parse(readFileSync(cwd + "/results/report.json"));
    assert.equal(unpaired.outcome, "INCONCLUSIVE");
    assert.equal(unpaired.regions.ORD.matchedRounds, 11);
    assert.equal(unpaired.regions.LAX.matchedRounds, 14);
    const duplicate = structuredClone(original);
    duplicate[0].probes[3].id = duplicate[1].probes[3].id;
    save("geo", duplicate);
    assert.equal(run().status, 1);
    const missing = structuredClone(original);
    missing[0].probes.pop();
    save("geo", missing);
    assert.equal(run().status, 1);
    const slowDrift = structuredClone(original);
    slowDrift[0].probes[3].colo = "CMH";
    slowDrift[0].probes[3].ttfb = 1500;
    save("geo", slowDrift);
    assert.equal(run().status, 1);
    assert.equal(JSON.parse(readFileSync(cwd + "/results/report.json")).outcome, "FAIL");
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
      if (records.length === 1)
        return new Response("other page", {
          status: 404,
          headers: { "cf-ray": "0123456789abcdef-MSP" },
        });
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
    const fresh = Array.isArray(locations);
    const source = fresh
      ? { city: locations[0].city, asn: locations[0].asn || 1, ip, calls: 0 }
      : clients.get(locations);
    assert.ok(source);
    assert.equal(ip, source.ip);
    const id = "measurement" + ++n;
    clients.set(id, source);
    const colo = route(source.city, ip, ++source.calls, source.asn);
    const arm = path.split("/").pop();
    return {
      id,
      results: [
        {
          probe: { city: source.city, country: "US", network: "qa", asn: source.asn },
          result: {
            headers: { ...headers[arm], "cf-ray": n.toString(16).padStart(16, "0") + "-" + colo },
            statusCode: ++slots === failedSlot ? 503 : 200,
            status: "finished",
            timings: { total: 160, firstByte: 80, download: 10 },
          },
        },
      ],
    };
  };
  const run = geography(
    { ...proof, key: "test" },
    (k, v) => (saved[k] = structuredClone(v)),
    send,
    {
      inventory: [{ country: "US", city: "Milwaukee" }],
      wait: async () => {},
    },
  );
  // Attach a rejection handler before yielding the promise to the caller.
  run.catch(() => {});
  return { saved, run };
}
const cities = { "Los Angeles": "LAX", Dallas: "DFW", Ashburn: "IAD" };
test("bounded missing Chicago ingress retains three complete regions", async () => {
  const { saved, run } = await simulate((city, ip) => cities[city] || (ip === 4 ? "CMH" : "ATL"));
  await assert.rejects(run, /Incomplete or failed geographic/);
  const e = geographicEvidence(saved.geo, proof);
  assert.equal(e.valid, false);
  assert.ok(e.reserved <= geographicBudget);
  assert.equal(e.regions.ORD.matchedRounds, 0);
  for (const colo of ["LAX", "DFW", "IAD"]) {
    assert.equal(e.regions[colo].matchedRounds, 14);
    assert.equal(e.regions[colo].timed, 56);
  }
});
test("recover run 6 route drift after two successful complete rotations", async () => {
  const { saved, run } = await simulate(
    (city, ip, calls, asn) =>
      cities[city] ||
      (city === "Chicago" && asn === 36352 && calls <= 8
        ? "ORD"
        : city === "Milwaukee" && ip === 6
          ? "ORD"
          : "CMH"),
  );
  await run;
  const e = geographicEvidence(saved.geo, proof);
  assert.equal(e.valid, true);
  assert.ok(e.regions.ORD.drift >= 3);
  assert.ok(e.regions.ORD.matchedRounds >= 12);
  assert.ok(e.regions.ORD.timed >= 56);
  assert.ok(e.all.some((r) => r.colo === "CMH"));
  assert.ok(e.paired.every((r) => r.colo === r.requested));
  assert.ok(e.reserved <= geographicBudget);
});
test("route drift within a rotation cannot create a paired cohort", async () => {
  const { saved, run } = await simulate(
    (city, ip, calls, asn) =>
      cities[city] ||
      (city === "Chicago" && asn === 36352 && calls <= 2
        ? "ORD"
        : city === "Milwaukee" && ip === 6
          ? "ORD"
          : "CMH"),
  );
  await run;
  const e = geographicEvidence(saved.geo, proof);
  assert.equal(e.valid, true);
  assert.equal(saved.geo.find((r) => r.requested === "ORD").probes.length, 3);
  assert.ok(e.all.some((r) => r.colo === "CMH"));
  assert.ok(e.paired.every((r) => r.colo === r.requested));
});
test("retain timed HTTP failure and reject campaign instead of replacing it", async () => {
  const { saved, run } = await simulate((city) => cities[city] || "ORD", 20);
  await assert.rejects(run, /Incomplete or failed geographic/);
  const e = geographicEvidence(saved.geo, proof);
  assert.equal(e.valid, false);
  assert.equal(e.all.filter((r) => !r.ok).length, 1);
});
test("reject provenance, duplicate ID and arm mutations", async () => {
  const { saved, run } = await simulate((city) => cities[city] || "ORD");
  await run;
  assert.equal(geographicEvidence(saved.geo, proof).valid, true);
  for (const mutate of [
    (g) => {
      g[0].probes[1].source = "other";
    },
    (g) => {
      g[0].probes[1].id = g[0].probes[0].id;
    },
    (g) => {
      g[0].probes[1].arm = g[0].probes[0].arm;
    },
    (g) => {
      g.find((r) => r.round === 1).reuse = "unrelated";
    },
    (g) => {
      g[0].probes[1].primary = !g[0].probes[1].primary;
    },
  ]) {
    const g = structuredClone(saved.geo);
    mutate(g);
    assert.equal(geographicEvidence(g, proof).valid, false);
  }
});

test("provider-shaped 404 after initial readiness does not discard the authority transition", async () => {
  let allowed = 1;
  const records = [],
    updates = [];
  const drifted = new Set();
  await preflight({
    proof,
    wait: async () => {},
    record: (row) => records.push(row),
    update: (a) => {
      updates.push(a);
      allowed = a;
    },
    get: async (arm) => {
      const key = updates.length + "/" + arm;
      if (arm === "authority" && !drifted.has(key)) {
        drifted.add(key);
        return new Response("provider route unavailable", {
          status: 404,
          headers: { "cf-ray": "0123456789abcdef-MSP" },
        });
      }
      const r = await get(arm, { QA: QA(allowed) });
      r.headers.set("cf-ray", "0123456789abcdef-IAD");
      return r;
    },
  });
  assert.deepEqual(updates, [1, 0, 1]);
  assert.equal(records.filter((r) => r.deliveryGap).length, 3);
  assert.equal(records.filter((r) => r.ok).length, 8);
  assert.equal(records.filter((r) => !r.allowed && r.ok).length, 2);
});

test("preflight never retries a Worker denial, invalid success or failed suppression", async () => {
  for (const wrong of [
    () => new Response(null, { status: 404 }),
    () => new Response("wrong HTML"),
    () => new Response(null, { status: 503 }),
  ]) {
    let calls = 0;
    await assert.rejects(
      preflight({
        proof,
        wait: async () => assert.fail("incorrect response retried"),
        record: () => {},
        update: () => {},
        get: async (arm) => {
          calls++;
          if (arm === "authority") return wrong();
          const r = await get(arm, { QA: QA() });
          r.headers.set("cf-ray", "0123456789abcdef-IAD");
          return r;
        },
      }),
      /authority preflight failed/,
    );
    assert.equal(calls, 3);
  }
  let calls = 0;
  await assert.rejects(
    preflight({
      proof,
      gapBudget: 3,
      wait: async () => {},
      record: () => {},
      update: () => assert.fail("mutation before readiness"),
      get: async () => {
        calls++;
        return new Response("provider unavailable", {
          status: 404,
          headers: { "cf-ray": "0123456789abcdef-MSP" },
        });
      },
    }),
    /delivery readiness exhausted/,
  );
  assert.equal(calls, 3);
});

test("pin a verified address with QA Host, account for DNS, and reject changed receipts", async (t) => {
  const host = "fixture.example.invalid";
  const address = "192.0.2.10";
  const clients = new Map();
  let n = 0,
    rows;
  const headers = {};
  for (const arm of arms) headers[arm] = Object.fromEntries((await get(arm, { QA: QA() })).headers);
  t.mock.method(globalThis, "fetch", async (_, opts) => JSON.parse(opts.body));
  const send = async (locations, path, ipVersion, { fetcher }) => {
    const body = await fetcher("unused", {
      body: JSON.stringify({ measurementOptions: { ipVersion, request: { path } } }),
    });
    const fresh = Array.isArray(locations);
    const city = fresh ? locations[0].city : clients.get(locations);
    const target = ipVersion === 4 ? address : "2001:db8::1";
    const pin = !fresh && city !== "Dallas";
    assert.equal(body.target, pin ? target : host);
    assert.equal(body.measurementOptions.request.host, pin ? host : undefined);
    assert.equal(body.measurementOptions.ipVersion, pin ? undefined : ipVersion);
    const id = "request" + ++n;
    clients.set(id, city);
    const colo = cities[city] || "ORD";
    return {
      id,
      results: [
        {
          probe: { country: "US", city, network: "qa", asn: 1 },
          result: {
            status: "finished",
            statusCode: 200,
            resolvedAddress: city === "Dallas" ? "192.0.2.11" : target,
            headers: {
              ...headers[path.split("/").pop()],
              "cf-ray": n.toString(16).padStart(16, "0") + "-" + colo,
            },
            timings: { total: 105, download: 5, firstByte: 80, dns: fresh ? 10 : 0 },
          },
        },
      ],
    };
  };
  await geography(
    { ...proof, host, key: "test" },
    (_, data) => {
      rows = data;
    },
    send,
    { answers: [address, "2001:db8::1"], inventory: [] },
  );
  assert.equal(geographicEvidence(rows, proof).valid, true);
  assert.equal(rows[0].probes[1].ttfb, 110);
  rows[0].probes[1].address = "192.0.2.12";
  assert.equal(geographicEvidence(rows, proof).valid, false);
});
