// Cloudflare usage spend guard.
//
// Cloudflare can hard-cap only Workers and Durable Objects (Billing > Spend
// limits); D1 has no cap and its budget alert arrives a day late. This guard
// reads the current billing cycle's usage from the GraphQL Analytics API,
// prices it with the published Workers Paid rates, and fails when a cycle or
// 24-hour budget is exceeded, or when a planned run would push usage past the
// included allowance. It needs only an Account Analytics: Read token.
import assert from "node:assert/strict";

export const ACCOUNTS = Object.freeze({
  // Billing cycles from the dashboard's Billable Usage view: QA renews on the
  // 22nd, production on the 9th.
  qa: Object.freeze({ id: "f51e8ccbc394e2d6016ff8c2c303d54b", cycleDay: 22 }),
  production: Object.freeze({ id: "d26430caa63ec55f6612e32f36aca5e9", cycleDay: 9 }),
});

// Workers Paid included usage and overage price per unit (USD).
export const METRICS = Object.freeze({
  d1RowsRead: { included: 25e9, usdPerUnit: 0.001 / 1e6, label: "D1 rows read" },
  d1RowsWritten: { included: 50e6, usdPerUnit: 1 / 1e6, label: "D1 rows written" },
  doRowsRead: { included: 25e9, usdPerUnit: 0.001 / 1e6, label: "Durable Objects rows read" },
  doRowsWritten: { included: 50e6, usdPerUnit: 1 / 1e6, label: "Durable Objects rows written" },
  doRequests: { included: 1e6, usdPerUnit: 0.15 / 1e6, label: "Durable Objects requests" },
  doGbSeconds: {
    included: 400e3,
    usdPerUnit: 12.5 / 1e6,
    label: "Durable Objects duration (GB-s)",
  },
  workersRequests: { included: 10e6, usdPerUnit: 0.3 / 1e6, label: "Workers requests" },
  workersCpuMs: { included: 30e6, usdPerUnit: 0.02 / 1e6, label: "Workers CPU ms" },
});

/** Most recent cycle start (UTC midnight) on or before `now`. */
export function cycleStart(now, day) {
  assert.ok(Number.isInteger(day) && day >= 1 && day <= 28, "cycle day 1-28");
  const d = new Date(now);
  let start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), day);
  if (start > d.getTime()) start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, day);
  return new Date(start);
}

const iso = (d) => d.toISOString().slice(0, 10);

const QUERY = `query($a:String!,$s:Date!,$e:Date!,$ts:Time!,$te:Time!){viewer{accounts(filter:{accountTag:$a}){
  d1:d1AnalyticsAdaptiveGroups(limit:1,filter:{date_geq:$s,date_leq:$e}){sum{rowsRead rowsWritten}}
  doStore:durableObjectsPeriodicGroups(limit:1,filter:{datetimeHour_geq:$ts,datetimeHour_lt:$te}){sum{rowsRead rowsWritten activeTime}}
  doReq:durableObjectsInvocationsAdaptiveGroups(limit:1,filter:{date_geq:$s,date_leq:$e}){sum{requests}}
  workers:workersInvocationsAdaptive(limit:1,filter:{datetime_geq:$ts,datetime_lt:$te}){sum{requests cpuTimeUs}}
}}}`;

/** Usage in [since, until) for one account, in billing units. */
export async function readUsage({ accountId, token, since, until, fetcher = fetch }) {
  assert.match(accountId, /^[a-f0-9]{32}$/);
  assert.ok(typeof token === "string" && token.length >= 20, "analytics token required");
  const r = await fetcher("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({
      query: QUERY,
      variables: {
        a: accountId,
        s: iso(since),
        // Date filters are whole days; the hour-level datasets use exact times.
        e: iso(new Date(until.getTime() - 1)),
        ts: since.toISOString(),
        te: until.toISOString(),
      },
    }),
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw Error("analytics_http_" + r.status);
  const j = await r.json();
  if (j.errors?.length)
    throw Error("analytics_error: " + String(j.errors[0]?.message).slice(0, 200));
  const a = j.data?.viewer?.accounts?.[0];
  assert.ok(a, "analytics_account_missing");
  const sum = (rows, key) => rows?.reduce((n, x) => n + (Number(x.sum?.[key]) || 0), 0) ?? 0;
  return {
    d1RowsRead: sum(a.d1, "rowsRead"),
    d1RowsWritten: sum(a.d1, "rowsWritten"),
    doRowsRead: sum(a.doStore, "rowsRead"),
    doRowsWritten: sum(a.doStore, "rowsWritten"),
    doRequests: sum(a.doReq, "requests"),
    // activeTime is microseconds at the 128 MB Durable Object allocation.
    doGbSeconds: (sum(a.doStore, "activeTime") / 1e6) * 0.125,
    workersRequests: sum(a.workers, "requests"),
    workersCpuMs: sum(a.workers, "cpuTimeUs") / 1000,
  };
}

/** Estimated overage cost of cumulative cycle usage. */
export function price(usage) {
  const lines = Object.entries(METRICS).map(([key, m]) => {
    const used = Number(usage[key]) || 0;
    const over = Math.max(0, used - m.included);
    return { key, label: m.label, used, included: m.included, usd: over * m.usdPerUnit };
  });
  return { lines, usd: lines.reduce((n, l) => n + l.usd, 0) };
}

/**
 * Decide whether usage is within budget.
 * - maxCycleUsd: estimated overage this billing cycle
 * - maxDailyUsd: overage added in the last 24 hours (runaway detection)
 * - reserve: units a planned run will use; it must fit in the included
 *   allowance, so the run itself can never create an overage.
 */
export function assess({ cycle, before24h, maxCycleUsd, maxDailyUsd, reserve = {} }) {
  const total = price(cycle);
  const earlier = price(before24h);
  const daily = Math.max(0, total.usd - earlier.usd);
  const problems = [];
  if (Number.isFinite(maxCycleUsd) && total.usd > maxCycleUsd)
    problems.push(`cycle overage $${total.usd.toFixed(2)} exceeds $${maxCycleUsd.toFixed(2)}`);
  if (Number.isFinite(maxDailyUsd) && daily > maxDailyUsd)
    problems.push(`last-24h overage $${daily.toFixed(2)} exceeds $${maxDailyUsd.toFixed(2)}`);
  for (const [key, units] of Object.entries(reserve)) {
    const m = METRICS[key];
    assert.ok(m, "unknown metric " + key);
    assert.ok(Number.isFinite(units) && units >= 0, "bad reserve " + key);
    const left = m.included - (Number(cycle[key]) || 0);
    if (units > left)
      problems.push(
        `${m.label}: planned ${Math.round(units).toLocaleString("en-US")} but only ${Math.max(0, Math.round(left)).toLocaleString("en-US")} left in the included allowance`,
      );
  }
  return {
    ok: problems.length === 0,
    problems,
    cycleUsd: total.usd,
    dailyUsd: daily,
    lines: total.lines,
  };
}

/** Read the current cycle and the cycle as of 24 hours ago, then assess. */
export async function checkAccount({
  name,
  token,
  now = Date.now(),
  maxCycleUsd,
  maxDailyUsd,
  reserve,
  fetcher,
}) {
  const account = ACCOUNTS[name];
  assert.ok(account, "unknown account " + name);
  const start = cycleStart(now, account.cycleDay);
  const until = new Date(now);
  const dayAgo = new Date(Math.max(start.getTime(), now - 24 * 3600e3));
  const cycle = await readUsage({ accountId: account.id, token, since: start, until, fetcher });
  const before24h =
    dayAgo.getTime() > start.getTime()
      ? await readUsage({ accountId: account.id, token, since: start, until: dayAgo, fetcher })
      : {};
  return {
    account: name,
    cycleStart: iso(start),
    ...assess({ cycle, before24h, maxCycleUsd, maxDailyUsd, reserve }),
  };
}

function parseArgs(argv) {
  const out = { reserve: {} };
  for (let i = 0; i < argv.length; i++) {
    const [k, v] = [argv[i], argv[i + 1]];
    if (k === "--account") ((out.account = v), i++);
    else if (k === "--max-cycle-usd") ((out.maxCycleUsd = Number(v)), i++);
    else if (k === "--max-daily-usd") ((out.maxDailyUsd = Number(v)), i++);
    else if (k === "--reserve") {
      const [metric, units] = v.split("=");
      out.reserve[metric] = Number(units);
      i++;
    } else throw Error("unknown argument " + k);
  }
  return out;
}

if (import.meta.url === "file://" + process.argv[1]) {
  const args = parseArgs(process.argv.slice(2));
  const result = await checkAccount({
    name: args.account,
    token: process.env.CLOUDFLARE_ANALYTICS_TOKEN,
    ...args,
  });
  const rows = result.lines
    .filter((l) => l.used > 0)
    .map(
      (l) =>
        `  ${l.label}: ${Math.round(l.used).toLocaleString("en-US")} of ${l.included.toLocaleString("en-US")} included, overage $${l.usd.toFixed(2)}`,
    );
  console.log(
    `${result.account} cycle since ${result.cycleStart}: estimated overage $${result.cycleUsd.toFixed(2)} (last 24h $${result.dailyUsd.toFixed(2)})\n${rows.join("\n")}`,
  );
  if (!result.ok) {
    for (const p of result.problems)
      console.log("::error::Spend guard (" + result.account + "): " + p);
    process.exit(2);
  }
}
