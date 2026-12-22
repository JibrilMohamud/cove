import assert from "node:assert/strict";
import test from "node:test";
import { assess, checkAccount, cycleStart, price, readUsage } from "./spend-guard.mjs";

test("cycle start is the most recent renewal day", () => {
  assert.equal(
    cycleStart(Date.parse("2026-12-22T10:00:00Z"), 22).toISOString(),
    "2026-12-22T00:00:00.000Z",
  );
  assert.equal(
    cycleStart(Date.parse("2026-12-21T23:59:00Z"), 22).toISOString(),
    "2026-11-22T00:00:00.000Z",
  );
  assert.equal(
    cycleStart(Date.parse("2027-01-03T00:00:00Z"), 9).toISOString(),
    "2026-12-09T00:00:00.000Z",
  );
});

test("prices the Dec 2026 incidents the way Cloudflare billed them", () => {
  // QA: 163.1M D1 rows written against 50M included.
  assert.equal(Math.round(price({ d1RowsWritten: 163.1e6 }).usd), 113);
  // Production: 42.79B Durable Objects rows read against 25B included.
  assert.equal(price({ doRowsRead: 42.79e9 }).usd.toFixed(2), "17.79");
  assert.equal(price({ d1RowsWritten: 49e6, doRowsRead: 24e9 }).usd, 0);
});

test("a planned run must fit in the included allowance", () => {
  const ok = assess({
    cycle: { d1RowsWritten: 40e6 },
    before24h: {},
    maxCycleUsd: 0,
    reserve: { d1RowsWritten: 4e6 },
  });
  assert.equal(ok.ok, true);
  const no = assess({
    cycle: { d1RowsWritten: 47e6 },
    before24h: {},
    maxCycleUsd: 0,
    reserve: { d1RowsWritten: 4e6 },
  });
  assert.equal(no.ok, false);
  assert.match(no.problems[0], /D1 rows written: planned 4,000,000 but only 3,000,000 left/);
});

test("cycle and 24-hour budgets trip independently", () => {
  const runaway = assess({
    cycle: { doRowsRead: 40e9 },
    before24h: { doRowsRead: 26e9 },
    maxCycleUsd: 40,
    maxDailyUsd: 2,
  });
  assert.equal(runaway.ok, false);
  assert.match(runaway.problems.join(), /last-24h overage \$14\.00 exceeds \$2\.00/);
  const steady = assess({
    cycle: { doRowsRead: 30e9 },
    before24h: { doRowsRead: 29.9e9 },
    maxCycleUsd: 40,
    maxDailyUsd: 2,
  });
  assert.equal(steady.ok, true);
  const over = assess({
    cycle: { d1RowsWritten: 51e6 },
    before24h: { d1RowsWritten: 51e6 },
    maxCycleUsd: 0,
  });
  assert.equal(over.ok, false);
});

test("reads every billed metric from one analytics query", async () => {
  const seen = [];
  const fetcher = async (url, init) => {
    seen.push(JSON.parse(init.body).variables);
    assert.equal(url, "https://api.cloudflare.com/client/v4/graphql");
    assert.equal(init.headers.authorization, "Bearer " + "t".repeat(40));
    return Response.json({
      data: {
        viewer: {
          accounts: [
            {
              d1: [{ sum: { rowsRead: 10, rowsWritten: 20 } }],
              doStore: [{ sum: { rowsRead: 30, rowsWritten: 40, activeTime: 8e6 } }],
              doReq: [{ sum: { requests: 50 } }],
              workers: [{ sum: { requests: 60, cpuTimeUs: 7000 } }],
            },
          ],
        },
      },
    });
  };
  const u = await readUsage({
    accountId: "f51e8ccbc394e2d6016ff8c2c303d54b",
    token: "t".repeat(40),
    since: new Date("2026-12-22T00:00:00Z"),
    until: new Date("2026-12-23T05:00:00Z"),
    fetcher,
  });
  assert.deepEqual(u, {
    d1RowsRead: 10,
    d1RowsWritten: 20,
    doRowsRead: 30,
    doRowsWritten: 40,
    doRequests: 50,
    doGbSeconds: 1,
    workersRequests: 60,
    workersCpuMs: 7,
  });
  assert.deepEqual(seen[0], {
    a: "f51e8ccbc394e2d6016ff8c2c303d54b",
    s: "2026-12-22",
    e: "2026-12-23",
    ts: "2026-12-22T00:00:00.000Z",
    te: "2026-12-23T05:00:00.000Z",
  });
});

test("fails closed without a token or on an analytics error", async () => {
  await assert.rejects(
    checkAccount({ name: "qa", token: undefined, maxCycleUsd: 0 }),
    /analytics token required/,
  );
  const fetcher = async () => Response.json({ errors: [{ message: "not authorized" }] });
  await assert.rejects(
    checkAccount({ name: "qa", token: "t".repeat(40), maxCycleUsd: 0, fetcher }),
    /analytics_error: not authorized/,
  );
});
