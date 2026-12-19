import { resolve4, resolve6 } from "node:dns/promises";
import { isIP } from "node:net";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  cohortTimesPass,
  sustainedLatencyPass,
  RELEASE_PERFORMANCE_POLICY as policy,
} from "./canonical-stage-thresholds.mjs";
import {
  validateHtml,
  percentile,
  safeCloudflareRay,
  safeProbeTelemetry,
  visibleServerBookCount,
} from "../check-production-storefront-performance.mjs";

const origin = "https://www.covereads.com";
const pause = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
export function assessPublicSamples(rows, offered, { sustained = false } = {}) {
  const times = rows.map((x) => x.ttfbMs);
  const complete = times.length > 0 && times.every((t) => Number.isFinite(t) && t >= 0);
  const maxMs = complete ? Math.max(...times) : null,
    p75Ms = complete ? percentile(times, 0.75) : null,
    p95Ms = complete ? percentile(times, 0.95) : null,
    p99Ms = complete ? percentile(times, 0.99) : null;
  return {
    offered,
    responses: rows.length,
    valid: rows.filter((x) => x.valid).length,
    maxMs,
    p75Ms,
    p95Ms,
    p99Ms,
    passed:
      rows.length === offered &&
      offered > 0 &&
      complete &&
      rows.every((x) => x.valid && x.launchDelayMs < 100) &&
      (sustained ? sustainedLatencyPass(maxMs, p95Ms, p99Ms) : cohortTimesPass(times)),
    rows,
  };
}
export async function sample(launchDelayMs = 0, fetcher = fetch) {
  const start = performance.now();
  let ttfbMs = null;
  let status = 0;
  let failure = "transport_or_body";
  let details = {};
  try {
    const r = await fetcher(origin + "/", {
      headers: {
        accept: "text/html",
        "accept-language": "en-US,en;q=0.9",
        "cache-control": "no-cache",
      },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    ttfbMs = performance.now() - start;
    status = r.status;
    const ray = safeCloudflareRay(r.headers);
    details = {
      ray,
      colo: ray?.split("-").at(-1) || null,
      providerChallenge: r.headers.get("cf-mitigated") === "challenge",
    };
    const html = await r.text();
    const contentType = r.headers.get("content-type") || "";
    details = {
      ...details,
      ...safeProbeTelemetry(r.headers, ttfbMs, performance.now() - start),
      cards: visibleServerBookCount(html),
      bytes: Buffer.byteLength(html),
      htmlContentType: contentType.toLowerCase().includes("text/html"),
    };
    failure =
      status !== 200
        ? "http_status"
        : !details.htmlContentType
          ? "non_html"
          : html.length > 4000000
            ? "oversize_html"
            : "missing_server_cards";
    validateHtml(r.status, contentType, html);
    return { ...details, ttfbMs, status, valid: true, launchDelayMs };
  } catch {
    return {
      ...details,
      ttfbMs: ttfbMs ?? performance.now() - start,
      status,
      valid: false,
      launchDelayMs,
      failure,
    };
  }
}

export function geographicRequest(locations) {
  // Per-location limit and a global limit are mutually exclusive. Reuse
  // the original measurement ID for later rounds on the exact same probes.
  return {
    type: "http",
    target: "www.covereads.com",
    locations,
    measurementOptions: {
      protocol: "HTTPS",
      request: {
        method: "GET",
        path: "/",
        headers: {
          accept: "text/html",
          "accept-language": "en-US,en;q=0.9",
          "cache-control": "no-cache",
        },
      },
    },
  };
}

// Chicago AS36352 oscillated between ORD and CMH. Prefer AS32181.
// A source city alone cannot attest edge ingress.
export const targets = [
  { city: "Chicago", colo: "ORD", asn: 32181, ip: 4 },
  { city: "Los Angeles", colo: "LAX", asn: 36352, ip: 6 },
  { city: "Ashburn", colo: "IAD", asn: 31898, ip: 4 },
  { city: "Dallas", colo: "DFW", asn: 36352, ip: 4 },
];
export function assessIngress(target, rows) {
  const metrics = assessPublicSamples(rows, 4);
  const qualified =
    rows.length === 4 &&
    rows.every(
      (r) =>
        r.city === target.city &&
        r.country === "US" &&
        r.asn === target.asn &&
        r.colo === target.colo &&
        r.ray,
    );
  return {
    ...metrics,
    city: target.city,
    requested: target.colo,
    qualified,
    status: !qualified ? "INCONCLUSIVE" : metrics.passed ? "PASS" : "FAIL",
    passed: qualified && metrics.passed,
  };
}

// Qualify transport on a separate trace, without looking at storefront latency.
// Keep all four real page samples, including failures and ingress changes.
export function qualifyRoute(target, probe, result, answers, id) {
  const ray = String(
    Object.entries(result.headers || {}).find(([k]) => k.toLowerCase() === "cf-ray")?.[1] || "",
  );
  const address = result.resolvedAddress,
    dns = result.timings?.dns;
  if (
    probe.city !== target.city ||
    probe.country !== "US" ||
    probe.asn !== target.asn ||
    result.status !== "finished" ||
    result.statusCode !== 200 ||
    result.tls?.authorized !== true ||
    !/^[0-9a-f]{16}-[A-Z]{3}$/i.test(ray) ||
    !ray.endsWith("-" + target.colo) ||
    !answers.has(address) ||
    isIP(address) !== target.ip ||
    !Number.isFinite(dns) ||
    dns < 0
  )
    return null;
  return { ...target, address, dns, id, ray };
}
export function pinnedRequest(route) {
  const req = geographicRequest(route.id);
  req.measurementOptions.request.host = req.target;
  req.target = route.address;
  return req;
}
export async function geographic() {
  const endpoint = "https://api.globalping.io/v1/measurements",
    measurementIds = [],
    rounds = [],
    qualification = [];
  const host = new URL(origin).hostname;
  const answers = new Set(
    (await Promise.all([resolve4(host).catch(() => []), resolve6(host).catch(() => [])])).flat(),
  );
  async function measure(body) {
    const created = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    if (created.status !== 202) {
      const detail = (await created.text()).slice(0, 500);
      throw Error("Globalping creation HTTP " + created.status + ": " + detail);
    }
    const { id } = await created.json();
    assert.match(id || "", /^[a-zA-Z0-9-]{10,100}$/);
    assert.ok(!measurementIds.includes(id), "Repeated geographic measurement");
    measurementIds.push(id);
    let completed;
    for (let i = 0; i < 45; i++) {
      await pause(1000);
      const r = await fetch(endpoint + "/" + id, { signal: AbortSignal.timeout(20000) });
      assert.equal(r.status, 200);
      const m = await r.json();
      if (m.status !== "in-progress") {
        completed = m;
        break;
      }
    }
    assert.ok(
      completed?.status === "finished" && completed.results?.length === 1,
      "Geographic request missing or measurement incomplete",
    );

    return { id, ...completed.results[0] };
  }
  const alternatives = {
    ORD: [31898, 36352, 63949, 63473],
    DFW: [63949, 20473],
    LAX: [35916, 25820],
    IAD: [14618, 213230],
  };
  const routes = await Promise.all(
    targets.map(async (target) => {
      // Fixed network order before measuring pages. No timing-based selection.
      for (const asn of [target.asn, ...alternatives[target.colo]]) {
        const request = geographicRequest([{ country: "US", city: target.city, asn, limit: 1 }]);
        request.measurementOptions.ipVersion = target.ip;
        request.measurementOptions.request.path = "/cdn-cgi/trace";
        try {
          const { id, probe, result } = await measure(request);
          const route = qualifyRoute({ ...target, asn }, probe, result, answers, id);
          qualification.push({
            id,
            colo: target.colo,
            asn,
            qualified: !!route,
            observed: safeCloudflareRay(new Headers(result.headers || {})) || null,
          });
          if (route) return route;
        } catch (error) {
          if (/429|quota/i.test(String(error))) throw error;
          qualification.push({
            colo: target.colo,
            asn,
            error: String(error.message).slice(0, 180),
          });
        }
      }
      return null;
    }),
  );
  // Warm each qualified colo's isolates once, untimed, as live traffic would.
  const warmup = await Promise.all(
    routes.filter(Boolean).map(async (target) => {
      try {
        const { id, result } = await measure(pinnedRequest(target));
        return { id, requested: target.colo, status: result.statusCode };
      } catch (error) {
        if (/429|quota/i.test(String(error))) throw error;
        return { requested: target.colo, error: String(error.message).slice(0, 180) };
      }
    }),
  );
  const rerouted = [];
  for (let round = 0; round < 4; round++) {
    if (round === 2) await pause(65000);
    rounds.push(
      await Promise.all(
        routes.filter(Boolean).map(async (target) => {
          // Anycast can move a single request to a neighbouring colo (ORD to
          // CMH). Re-measure on the same pinned probe only when the observed
          // ingress differs; never select on timing. Moved rows stay evidence.
          let row = await pageRow(target);
          for (let retry = 0; retry < 3 && row.colo !== target.colo; retry++) {
            rerouted.push(row);
            row = await pageRow(target);
          }
          return row;
        }),
      ),
    );
  }
  async function pageRow(target) {
    const { id, probe, result } = await measure(pinnedRequest(target));

    const t = result.timings || {},
      parts = [target.dns, t.dns ?? 0, t.tcp, t.tls ?? 0, t.firstByte];
    const headers = Object.fromEntries(
      Object.entries(result.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
    );
    return {
      id,
      address: result.resolvedAddress,
      chargedDns: target.dns,
      city: probe.city,
      asn: probe.asn,
      requested: target.colo,
      country: probe.country,
      colo: String(headers["cf-ray"] || "")
        .split("-")
        .at(-1),
      ray: safeCloudflareRay(new Headers({ "cf-ray": String(headers["cf-ray"] || "") })),
      status: result.statusCode,
      providerTimings: {
        dns: t.dns,
        tcp: t.tcp,
        tls: t.tls,
        firstByte: t.firstByte,
        download: t.download,
        total: t.total,
      },
      serverTiming: String(headers["server-timing"] || "")
        .split(",")
        .map((part) => part.trim())
        .filter((part) =>
          /^(?:cove_[a-z0-9_]+|cfEdge|cfWorker|cfOrigin);dur=[0-9]+(?:\.[0-9]+)?$/.test(part),
        )
        .join(", "),
      ttfbMs: parts.every((x) => Number.isFinite(x) && x >= 0)
        ? parts.reduce((a, b) => a + b, 0)
        : null,
      valid:
        result.resolvedAddress === target.address &&
        result.status === "finished" &&
        result.statusCode === 200 &&
        result.tls?.authorized === true &&
        String(headers["content-type"] || "").includes("text/html") &&
        /cove/i.test(result.rawBody || ""),
      launchDelayMs: 0,
    };
  }
  const cohorts = targets.map((t, i) =>
    assessIngress(
      routes[i] || t,
      rounds.flat().filter((x) => x.requested === t.colo),
    ),
  );
  return {
    source: "globalping-direct-public-https",
    qualification,
    routes,
    sourceCities: targets.map((t) => t.city),
    measurementIds,
    warmup,
    rerouted,
    ingressColos: [...new Set(rounds.flat().map((r) => r.colo))],
    cohorts,
    passed: cohorts.every((x) => x.passed),
  };
}
async function browserLab() {
  const { chromium, devices } = await import("@playwright/test"),
    browser = await chromium.launch();
  const profiles = [];
  try {
    for (const name of ["desktop", "mobile-4g"]) {
      const rows = [];
      for (let i = 0; i < 4; i++) {
        const context = await browser.newContext({
          ...(name === "desktop"
            ? { viewport: { width: 1440, height: 1000 } }
            : devices["Pixel 5"]),
          serviceWorkers: "block",
        });
        try {
          const page = await context.newPage(),
            cdp = await context.newCDPSession(page);
          await cdp.send("Network.enable");
          await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
          if (name === "mobile-4g") {
            await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
            await cdp.send("Network.emulateNetworkConditions", {
              offline: false,
              latency: 150,
              downloadThroughput: 200000,
              uploadThroughput: 93750,
            });
          }
          await page.addInitScript(() => {
            window.__coveLcp = null;
            new PerformanceObserver((list) => {
              for (const e of list.getEntries()) window.__coveLcp = e.startTime;
            }).observe({ type: "largest-contentful-paint", buffered: true });
          });
          const response = await page.goto(origin + "/", {
            waitUntil: "domcontentloaded",
            timeout: 30000,
          });
          assert.equal(response?.status(), 200);
          await page.locator(".book-card").first().waitFor({ timeout: 15000 });
          // Both storefront implementations publish the readiness marker.
          // Also exercise the native module's actual control after capturing
          // LCP so the interaction cannot skew the timing.
          const timing = response.headers()["server-timing"] || "";
          const thin = timing.split(",").some((part) => part.trim() === "cove_native_thin;dur=0");
          await page.locator('html[data-cove-client-ready="true"]').waitFor({ timeout: 15000 });
          await page.waitForTimeout(2500);
          const row = await page.evaluate(() => ({
            ttfbMs: performance.getEntriesByType("navigation")[0]?.responseStart,
            lcpMs: window.__coveLcp,
          }));
          if (thin) {
            await page.locator("#thin-filter-toggle").click({ timeout: 5000 });
            await page.locator("#thin-filter-dialog[open]").waitFor({ timeout: 5000 });
            assert.equal(
              await page.locator("#thin-filter-toggle").getAttribute("aria-expanded"),
              "true",
            );
          }
          rows.push({
            ...row,
            nativeThin: thin,
            valid: Number.isFinite(row.lcpMs) && row.lcpMs > 0,
            launchDelayMs: 0,
          });
        } catch (error) {
          rows.push({
            valid: false,
            ttfbMs: null,
            lcpMs: null,
            launchDelayMs: 0,
            failure: String(error?.name || "BrowserError"),
          });
        } finally {
          await context.close();
        }
      }
      const assessment = assessPublicSamples(rows, 4),
        lcpP75Ms = percentile(
          rows.map((x) => x.lcpMs),
          0.75,
        );
      profiles.push({
        name,
        ...assessment,
        lcpP75Ms,
        passed: assessment.passed && Number.isFinite(lcpP75Ms) && lcpP75Ms < policy.browserLcpP75Ms,
      });
    }
  } finally {
    await browser.close();
  }
  return { profiles, passed: profiles.every((p) => p.passed) };
}
export async function certifyPublicProduction() {
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(process.env.GITHUB_EVENT_NAME, "workflow_dispatch");
  const report = {
    schema: "cove.public-production-performance.v1",
    sha: process.env.GITHUB_SHA,
    runId: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    origin,
    policy,
    cohorts: [],
    sustained: [],
    diagnosticsPassed: false,
    passed: false,
  };
  mkdirSync("artifacts/final-release", { recursive: true });
  const save = () =>
    writeFileSync(
      "artifacts/final-release/performance.json",
      JSON.stringify(report, null, 2) + "\n",
    );
  save();
  // A live storefront keeps edge isolates and client connections warm. Right
  // after a deployment neither exists, so the first burst pays isolate start
  // and one TLS handshake per socket. Open (and keep alive) 32 sockets with an
  // untimed burst first; the cohorts then gate server concurrency, not cold
  // start. Warm-up rows are retained as evidence but never assessed.
  report.warmup = (await Promise.all(Array.from({ length: 32 }, () => sample()))).map(
    ({ ttfbMs, status, colo, valid }) => ({ ttfbMs, status, colo, valid }),
  );
  save();
  for (const count of [1, 4, 8, 16, 32]) {
    const result = assessPublicSamples(
      await Promise.all(Array.from({ length: count }, () => sample())),
      count,
    );
    report.cohorts.push(result);
    save();
    if (!result.passed) break;
  }
  // Collect both independent diagnostics even when one provider fails.
  try {
    report.geography = await geographic();
  } catch (error) {
    report.geography = { passed: false, problem: String(error.message).slice(0, 700) };
  }
  save();
  try {
    report.browser = await browserLab();
  } catch (error) {
    report.browser = { passed: false, problem: String(error.message).slice(0, 700) };
  }
  report.diagnosticsPassed =
    report.cohorts.length === 5 &&
    report.cohorts.every((x) => x.passed) &&
    report.geography.passed &&
    report.browser.passed;
  // A single runner cannot offer the required 4,000 requests while
  // respecting the deployed 180-per-minute per-IP limiter. Only the fleet
  // evidence aggregator can certify sustained production capacity.
  report.problem = "Sustained acceptance requires synchronized independent client evidence";
  save();
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await certifyPublicProduction();
  console.log(
    JSON.stringify({
      diagnosticsPassed: report.diagnosticsPassed,
      cohorts: report.cohorts.map(({ rows, ...metrics }) => metrics),
      geography: report.geography?.problem || report.geography?.passed,
      browser: report.browser?.problem || report.browser?.passed,
    }),
  );
  // Numeric per-sample evidence in the log, so a failure is diagnosable
  // without downloading the artifact.
  const round = (x) => (Number.isFinite(x) ? Math.round(x) : x);
  console.log(
    JSON.stringify({
      warmup: (report.warmup || []).map((r) => [round(r.ttfbMs), r.status, r.colo]),
      cohorts: report.cohorts.map((c) =>
        c.rows.map((r) => [round(r.ttfbMs), round(r.outsideAppMs), r.colo, r.status, r.timing]),
      ),
      geography: (report.geography?.cohorts || []).map((c) => ({
        city: c.city,
        status: c.status,
        rows: (c.rows || []).map((r) => [
          round(r.ttfbMs),
          r.colo,
          r.providerTimings,
          r.serverTiming,
        ]),
      })),
      rerouted: (report.geography?.rerouted || []).map((r) => [
        r.requested,
        r.colo,
        round(r.ttfbMs),
      ]),
    }),
  );
  // The legacy complete-release caller cannot mistake diagnostics for a pass.
  if (!process.argv.includes("--diagnostics") || !report.diagnosticsPassed) process.exitCode = 1;
}
