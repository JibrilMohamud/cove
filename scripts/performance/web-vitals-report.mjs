// Real-user page speed report: 75th-percentile Core Web Vitals per page type
// and width class, from the anonymous beacons in src/lib/web-vitals.ts.
//
//   CLOUDFLARE_API_TOKEN=<token with Account Analytics Read> \
//     node scripts/performance/web-vitals-report.mjs [hours=24] [country]
//
// Thresholds are Google's "good" limits: LCP 2.5 s, INP 200 ms, CLS 0.1,
// FCP 1.8 s, TTFB 0.8 s. Timings of -1 (not measured on that view) are left out.
const account = process.env.CLOUDFLARE_ACCOUNT_ID || "d26430caa63ec55f6612e32f36aca5e9";
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!token) throw Error("Set CLOUDFLARE_API_TOKEN (Account Analytics Read).");
const hours = Math.min(24 * 90, Math.max(1, Number(process.argv[2] || 24) || 24));
const country = process.argv[3] || "";
if (country && !/^[A-Z]{2}$/.test(country)) throw Error("Country is a two-letter code.");

const METRICS = [
  ["lcp", "double1", 2500],
  ["cls", "double2", 0.1],
  ["inp", "double3", 200],
  ["fcp", "double4", 1800],
  ["ttfb", "double5", 800],
];

async function sql(query) {
  const response = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${account}/analytics_engine/sql`,
    { method: "POST", headers: { authorization: `Bearer ${token}` }, body: query },
  );
  if (!response.ok) throw Error(`SQL API ${response.status}: ${await response.text()}`);
  return (await response.json()).data;
}

const where = `timestamp > NOW() - INTERVAL '${hours}' HOUR${country ? ` AND blob5 = '${country}'` : ""}`;
const rows = new Map();
const views = await sql(
  `SELECT blob1 AS page, blob4 AS width, SUM(_sample_interval) AS views FROM cove_web_vitals WHERE ${where} GROUP BY page, width`,
);
for (const row of views) rows.set(`${row.page}|${row.width}`, { ...row });
for (const [name, column] of METRICS) {
  const result = await sql(
    `SELECT blob1 AS page, blob4 AS width, quantileExactWeighted(0.75)(${column}, _sample_interval) AS p75 FROM cove_web_vitals WHERE ${where} AND ${column} >= 0 GROUP BY page, width`,
  );
  for (const row of result) {
    const key = `${row.page}|${row.width}`;
    rows.set(key, { ...(rows.get(key) || { page: row.page, width: row.width }), [name]: row.p75 });
  }
}

const cell = (name, value, limit) =>
  value === undefined
    ? "-"
    : (name === "cls" ? Number(value).toFixed(3) : `${Math.round(value)} ms`) +
      (Number(value) <= limit ? "" : " !");
console.log(
  `p75 over the last ${hours} h${country ? ` in ${country}` : ""} ("!" = over the good limit)`,
);
console.log(["page", "width", "views", ...METRICS.map(([n]) => n)].join("\t"));
for (const row of [...rows.values()].sort((a, b) => Number(b.views) - Number(a.views)))
  console.log(
    [
      row.page,
      row.width === "m" ? "phone" : "desktop",
      row.views ?? 0,
      ...METRICS.map(([name, , limit]) => cell(name, row[name], limit)),
    ].join("\t"),
  );
