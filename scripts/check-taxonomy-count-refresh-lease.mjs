import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";

const source = fs.readFileSync("src/features/fore/taxonomy-counts-cache.server.ts", "utf8");
const cacheUtility = fs.readFileSync("src/features/fore/catalog-cache.server.ts", "utf8");
const caller = fs.readFileSync("src/features/fore/taxonomy.server.ts", "utf8");
const api = fs.readFileSync("src/features/fore/api.server.ts", "utf8");
const publicCache = fs.readFileSync("src/features/fore/public-api-cache.server.ts", "utf8");
const storefront = fs.readFileSync("src/features/fore/Store.tsx", "utf8");
assert.match(source, /ON CONFLICT\(key\) DO UPDATE SET\s+body=excluded.body/);
assert.match(source, /RETURNING body/);
assert.match(cacheUtility, /WHERE key=\? AND body=\? AND expires_at>\?/);
assert.match(cacheUtility, /ON CONFLICT\(key\) DO UPDATE/);
assert.match(cacheUtility, /const leaseFence = guard/);
assert.match(source, /DELETE FROM api_cache WHERE key=\? AND body=\?/);
assert.match(source, /MAX_STALE_MS = 3_600_000/);
assert.match(source, /const GLOBAL_REFRESH_KEY = REFRESH_PREFIX \+ "global"/);
assert.match(source, /const refreshKey = GLOBAL_REFRESH_KEY/);
assert.doesNotMatch(source, /const refreshKey = REFRESH_PREFIX \+ hash/);
assert.doesNotMatch(source, /error\.message/);
assert.match(caller, /countsPending: countState.pending/);
assert.match(api, /execution\?\.waitUntil \? \(work\) => execution.waitUntil\?\.\(work\)/);
assert.match(publicCache, /path === "\/api\/fore\/taxonomy" && data.countsPending === true/);
assert.match(storefront, /countsPending\?: boolean/);
assert.match(
  storefront,
  /refetchInterval: \(query\) =>\s*query\.state\.data\?\.countsPending && !query\.state\.error\s*\? Math\.min\(60000, 5000 \* 2 \*\* Math\.min\(4, query\.state\.dataUpdateCount - 1\)\)\s*: false/,
);
assert.match(storefront, /if \(!countsPending && node.count <= 0\) return null/);
assert.match(storefront, /countsPending \|\| child.count > 0/);
assert.match(storefront, /countsPending \|\| n.count > 0/);
assert.match(storefront, /aria-label=\{countsPending \? "Count updating" : undefined\}/);

const output = await build({
  entryPoints: ["src/features/fore/taxonomy-counts-cache.server.ts"],
  platform: "neutral",
  format: "esm",
  bundle: true,
  write: false,
});
const { presentationTaxonomyCounts } = await import(
  "data:text/javascript;base64," + Buffer.from(output.outputFiles[0].text).toString("base64")
);

const sqlite = new DatabaseSync(":memory:");
sqlite.exec(
  "CREATE TABLE api_cache(key TEXT PRIMARY KEY,body TEXT NOT NULL,expires_at INTEGER NOT NULL)",
);
let writes = 0;
const db = {
  prepare(sql) {
    const statement = sqlite.prepare(sql);
    return {
      bind(...params) {
        return {
          async first() {
            return statement.get(...params) || null;
          },
          async run() {
            const result = statement.run(...params);
            if (sql.includes("INSERT INTO api_cache")) writes += result.changes;
            return result;
          },
        };
      },
    };
  },
  async batch(statements) {
    for (const statement of statements) await statement.run();
  },
};
let now = Date.now();
const clock = () => now;
const jobs = [];
const defer = (job) => jobs.push(job);
let expensiveCalls = 0;
let unblock;
const barrier = new Promise((resolve) => {
  unblock = resolve;
});
const expensive = async () => {
  expensiveCalls++;
  await barrier;
  return [{ node_id: "fiction", product_count: 25 }];
};
const states = [];
const parallel = await Promise.all(
  Array.from({ length: 16 }, () => {
    const state = { pending: false };
    states.push(state);
    return presentationTaxonomyCounts(db, "US", "en", expensive, clock, defer, state);
  }),
);
assert.ok(
  parallel.every((x) => x.length === 0),
  "Cold reads must not block on multi-second UI aggregation",
);
assert.ok(
  states.every((s) => s.pending),
  "Temporary missing labels must be marked",
);
unblock();
await Promise.all(jobs.splice(0));
assert.equal(
  expensiveCalls,
  1,
  "All 16 independent requests must share only one D1-leased refresh",
);
assert.ok(writes >= 1);
let state = { pending: false };
const live = await presentationTaxonomyCounts(db, "US", "en", expensive, clock, defer, state);
assert.equal(live[0]?.product_count, 25);
assert.equal(state.pending, false);
assert.equal(expensiveCalls, 1, "Fresh counts never trigger a second expensive query");

// Different language/country display counts must not each launch a large
// independent primary-D1 scan during one burst. The shared lease is ONLY a
// concurrency budget, not a country-independent cached eligibility decision.
let globalReached;
const globalEntered = new Promise((resolve) => {
  globalReached = resolve;
});
let releaseGlobal;
const globalBarrier = new Promise((resolve) => {
  releaseGlobal = resolve;
});
let globalScans = 0;
const firstCountryState = { pending: false };
const firstMarket = await presentationTaxonomyCounts(
  db,
  "FI",
  "it",
  async () => {
    globalScans++;
    globalReached();
    await globalBarrier;
    return [{ node_id: "FI", product_count: 31 }];
  },
  clock,
  defer,
  firstCountryState,
);
assert.deepEqual(firstMarket, []);
assert.equal(firstCountryState.pending, true);
const [globalOwner] = jobs.splice(0);
await globalEntered;
const competitors = [
  ["NO", "sv", 32],
  ["PL", "pl", 33],
];
const competitorStates = [];
const otherMarkets = await Promise.all(
  competitors.map(([country, lang, count]) => {
    const state = { pending: false };
    competitorStates.push(state);
    return presentationTaxonomyCounts(
      db,
      country,
      lang,
      async () => {
        globalScans++;
        return [{ node_id: country, product_count: count }];
      },
      clock,
      defer,
      state,
    );
  }),
);
assert.ok(otherMarkets.every((x) => x.length === 0));
assert.ok(competitorStates.every((x) => x.pending));
assert.equal(jobs.length, 2);
await Promise.all(jobs.splice(0));
assert.equal(globalScans, 1, "Only one in-flight expensive recount across all markets");
releaseGlobal();
await globalOwner;
assert.equal(
  (await presentationTaxonomyCounts(db, "FI", "it", async () => [], clock, defer))[0]
    ?.product_count,
  31,
  "The first market publishes only its own independent display result",
);
let otherScans = 0;
const otherPending = await presentationTaxonomyCounts(
  db,
  "NO",
  "sv",
  async () => {
    otherScans++;
    return [{ node_id: "NO", product_count: 32 }];
  },
  clock,
  defer,
);
assert.deepEqual(otherPending, []);
await Promise.all(jobs.splice(0));
assert.equal(otherScans, 1, "The skipped market must eventually refresh on its own request");
const otherReady = await presentationTaxonomyCounts(
  db,
  "NO",
  "sv",
  async () => {
    throw Error("Unnecessary second market recount");
  },
  clock,
  defer,
);
assert.deepEqual(otherReady, [{ node_id: "NO", product_count: 32 }]);
assert.deepEqual(
  await presentationTaxonomyCounts(db, "PL", "pl", async () => [], clock, defer),
  [],
  "An unrefreshed market must not inherit another market's result",
);
await Promise.all(jobs.splice(0));

// Refresh proactively near expiration. Respond with current display labels;
// the new aggregation is performed in request-owned waitUntil, never shared
// as a Worker-global I/O promise or an authorization cache.
now += 3_500_000; // 100 s before the one-hour TTL ends
let updateCalls = 0;
const refresh = async () => {
  updateCalls++;
  return [{ node_id: "fiction", product_count: 26 }];
};
state = { pending: false };
const early = await presentationTaxonomyCounts(db, "US", "en", refresh, clock, defer, state);
assert.equal(early[0]?.product_count, 25);
assert.equal(state.pending, false);
await Promise.all(jobs.splice(0));
assert.equal(updateCalls, 1);
assert.equal(
  (await presentationTaxonomyCounts(db, "US", "en", refresh, clock, defer))[0]?.product_count,
  26,
);

// Stale result is presentation-only; it may be reused briefly while one
// refresh recomputes current display counts. Not a customer-rights check.
now += 3_610_000; // 10 s after the refreshed entry expires
let staleCalls = 0;
const afterExpiry = async () => {
  staleCalls++;
  return [{ node_id: "fiction", product_count: 27 }];
};
state = { pending: false };
const stale = await presentationTaxonomyCounts(db, "US", "en", afterExpiry, clock, defer, state);
assert.equal(stale[0]?.product_count, 26);
assert.equal(state.pending, false);
await Promise.all(jobs.splice(0));
assert.equal(staleCalls, 1);

// No cached value: return pending immediately and populate from live rights.
// The public cache must never store the zero-count temporary response.
state = { pending: false };
const coldCountry = await presentationTaxonomyCounts(
  db,
  "GB",
  "fr",
  async () => [{ node_id: "fiction", product_count: 2 }],
  clock,
  defer,
  state,
);
assert.deepEqual(coldCountry, []);
assert.equal(state.pending, true);
await Promise.all(jobs.splice(0));
state.pending = false;
assert.equal(
  (await presentationTaxonomyCounts(db, "GB", "fr", async () => [], clock, defer, state))[0]
    ?.product_count,
  2,
);
assert.equal(state.pending, false);

// A rejected aggregation releases the lease, so the next request can retry.
state = { pending: false };
assert.deepEqual(
  await presentationTaxonomyCounts(
    db,
    "CA",
    "es",
    async () => {
      throw Error("replica temporarily unavailable");
    },
    clock,
    defer,
    state,
  ),
  [],
);
await Promise.all(jobs.splice(0));
const retried = await presentationTaxonomyCounts(
  db,
  "CA",
  "es",
  async () => [{ node_id: "fiction", product_count: 7 }],
  clock,
  defer,
);
assert.deepEqual(retried, []);
await Promise.all(jobs.splice(0));
assert.equal(
  (await presentationTaxonomyCounts(db, "CA", "es", async () => [], clock, defer))[0]
    ?.product_count,
  7,
);

// Force lease expiration and takeover while the first D1 aggregation is
// STILL IN FLIGHT. Its eventual completion must not publish old results or
// release the newer owner's lock (which could cause a stampede).
let firstStarted;
const firstReady = new Promise((resolve) => {
  firstStarted = resolve;
});
let releaseFirst;
const firstBarrier = new Promise((resolve) => {
  releaseFirst = resolve;
});
let secondStarted;
const secondReady = new Promise((resolve) => {
  secondStarted = resolve;
});
let releaseSecond;
const secondBarrier = new Promise((resolve) => {
  releaseSecond = resolve;
});
state = { pending: false };
await presentationTaxonomyCounts(
  db,
  "DE",
  "de",
  async () => {
    firstStarted();
    await firstBarrier;
    return [{ node_id: "fiction", product_count: 501 }];
  },
  clock,
  defer,
  state,
);
assert.equal(state.pending, true);
await firstReady;
assert.equal(jobs.length, 1);
const firstJob = jobs.shift();

now += 30_001; // lease expiry; current owner has not finished its query
await presentationTaxonomyCounts(
  db,
  "DE",
  "de",
  async () => {
    secondStarted();
    await secondBarrier;
    return [{ node_id: "fiction", product_count: 502 }];
  },
  clock,
  defer,
);
await secondReady;
assert.equal(jobs.length, 1);
const secondJob = jobs.shift();
// Simulate a still-usable stale UI count while the replacement lease runs.
// The superseded worker must not evict it via unrelated cache pruning.
const digest = await crypto.subtle.digest(
  "SHA-256",
  new TextEncoder().encode(JSON.stringify(["DE", "de"])),
);
const displayKey =
  "taxonomy-counts:v1:" +
  [...new Uint8Array(digest)].map((n) => n.toString(16).padStart(2, "0")).join("");
const staleDisplay = JSON.stringify([{ node_id: "fiction", product_count: 500 }]);
sqlite
  .prepare("INSERT INTO api_cache(key,body,expires_at) VALUES(?,?,?)")
  .run(displayKey, staleDisplay, now - 1);
releaseFirst();
await firstJob;
assert.equal(
  sqlite.prepare("SELECT body FROM api_cache WHERE key=?").get(displayKey)?.body,
  staleDisplay,
  "Superseded refresh may not delete a still-displayable stale count",
);
const leases = sqlite
  .prepare("SELECT body FROM api_cache WHERE key LIKE 'taxonomy-counts-refresh:%'")
  .all();
assert.equal(leases.length, 1, "Expired old worker must not erase the replacement lease");
assert.notEqual(leases[0].body, "refreshing");
releaseSecond();
await secondJob;
assert.equal(
  (await presentationTaxonomyCounts(db, "DE", "de", async () => [], clock, defer))[0]
    ?.product_count,
  502,
  "New lease owner must win; old expired output must never overwrite it",
);
assert.equal(
  sqlite
    .prepare("SELECT COUNT(*) total FROM api_cache WHERE key LIKE 'taxonomy-counts-refresh:%'")
    .get().total,
  0,
  "Lease owners must release their own completed entries",
);

// No caller lacking a waitUntil gets the async/possibly stale path.
const legacy = await presentationTaxonomyCounts(
  db,
  "AU",
  "",
  async () => [{ node_id: "fiction", product_count: 9 }],
  clock,
);
assert.deepEqual(legacy, [{ node_id: "fiction", product_count: 9 }]);
const caches = sqlite.prepare("SELECT key,body FROM api_cache").all();
assert.ok(caches.every((r) => !r.body.includes("product_id")));
sqlite.close();
console.log(
  "Taxonomy presentation lease: 16-request cold stampede, TTL refresh, bounded stale, failure release, market isolation and rights boundaries PASS",
);
