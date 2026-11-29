import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  cohortTimesPass,
  sustainedLatencyPass,
  RELEASE_PERFORMANCE_POLICY as policy,
} from "./canonical-stage-thresholds.mjs";
import { validateHtml, percentile } from "../check-production-storefront-performance.mjs";

const origin = "https://www.covereads.com";
const pause = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
export function assessPublicSamples(rows, offered, { sustained = false } = {}) {
  const times = rows.map((x) => x.ttfbMs);
  const maxMs = Math.max(...times),
    p75Ms = percentile(times, 0.75),
    p95Ms = percentile(times, 0.95),
    p99Ms = percentile(times, 0.99);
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
      rows.every((x) => x.valid && x.launchDelayMs < 100) &&
      (sustained ? sustainedLatencyPass(maxMs, p95Ms, p99Ms) : cohortTimesPass(times)),
    rows,
  };
}
async function sample(launchDelayMs = 0) {
  const start = performance.now();
  let ttfbMs = null,
    status = 0;
  try {
    const r = await fetch(origin + "/", {
      headers: { "accept-language": "en-US,en;q=0.9", "cache-control": "no-cache" },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    ttfbMs = performance.now() - start;
    status = r.status;
    validateHtml(r.status, r.headers.get("content-type") || "", await r.text());
    return {
      ttfbMs,
      status,
      valid: true,
      launchDelayMs,
      colo: r.headers.get("cf-ray")?.split("-").at(-1) || null,
    };
  } catch {
    return { ttfbMs: ttfbMs ?? performance.now() - start, status, valid: false, launchDelayMs };
  }
}
async function geographic() {
  const endpoint = "https://api.globalping.io/v1/measurements",
    cities = ["Chicago", "Los Angeles", "Ashburn", "Dallas"],
    rounds = [];
  let locations = cities.map((city) => ({ country: "US", city, limit: 1 }));
  for (let round = 0; round < 4; round++) {
    const created = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "http",
        target: "www.covereads.com",
        locations,
        limit: 4,
        measurementOptions: {
          protocol: "HTTPS",
          request: {
            method: "GET",
            path: "/",
            headers: { "accept-language": "en-US,en;q=0.9", "cache-control": "no-cache" },
          },
        },
      }),
      signal: AbortSignal.timeout(20000),
    });
    assert.equal(created.status, 202, "Independent geographic measurement unavailable");
    const { id } = await created.json();
    assert.match(id || "", /^[a-zA-Z0-9-]{10,100}$/);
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
      completed && completed.results?.length === 4,
      "Geographic request missing or measurement incomplete",
    );
    const rows = completed.results.map(({ probe, result }) => {
      const t = result.timings || {},
        parts = [t.dns ?? 0, t.tcp, t.tls ?? 0, t.firstByte];
      const headers = Object.fromEntries(
        Object.entries(result.headers || {}).map(([k, v]) => [k.toLowerCase(), v]),
      );
      return {
        city: probe.city,
        country: probe.country,
        colo: String(headers["cf-ray"] || "")
          .split("-")
          .at(-1),
        ttfbMs: parts.every((x) => Number.isFinite(x) && x >= 0)
          ? parts.reduce((a, b) => a + b, 0)
          : null,
        valid:
          result.status === "finished" &&
          result.statusCode === 200 &&
          result.tls?.authorized === true &&
          String(headers["content-type"] || "").includes("text/html") &&
          /cove/i.test(result.rawBody || ""),
        launchDelayMs: 0,
      };
    });
    assert.ok(
      cities.every((city) => rows.some((r) => r.city === city && r.country === "US")),
      "Required independent US source cities missing",
    );
    rounds.push(rows);
    locations = id;
  }
  const cohorts = cities.map((city) => ({
    city,
    ...assessPublicSamples(
      rounds.flat().filter((x) => x.city === city),
      4,
    ),
  }));
  return {
    source: "globalping-direct-public-https",
    sourceCities: cities,
    ingressColos: [...new Set(rounds.flat().map((x) => x.colo))],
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
          await page.locator('html[data-cove-client-ready="true"]').waitFor({ timeout: 15000 });
          await page.waitForTimeout(2500);
          const row = await page.evaluate(() => ({
            ttfbMs: performance.getEntriesByType("navigation")[0]?.responseStart,
            lcpMs: window.__coveLcp,
          }));
          rows.push({
            ...row,
            valid: Number.isFinite(row.lcpMs) && row.lcpMs > 0,
            launchDelayMs: 0,
          });
        } catch {
          rows.push({ valid: false, ttfbMs: null, lcpMs: null, launchDelayMs: 0 });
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
    origin,
    policy,
    cohorts: [],
    sustained: [],
    passed: false,
  };
  mkdirSync("artifacts/final-release", { recursive: true });
  const save = () =>
    writeFileSync(
      "artifacts/final-release/performance.json",
      JSON.stringify(report, null, 2) + "\n",
    );
  save();
  try {
    for (const count of [1, 4, 8, 16, 32]) {
      report.cohorts.push(
        assessPublicSamples(
          await Promise.all(Array.from({ length: count }, () => sample())),
          count,
        ),
      );
      save();
    }
    for (let phase = 0; phase < 2; phase++) {
      const started = performance.now(),
        pending = [];
      for (let n = 0; n < 2000; n++) {
        const target = started + n * 10;
        await pause(target - performance.now());
        pending.push(sample(Math.max(0, performance.now() - target)));
      }
      report.sustained.push(
        assessPublicSamples(await Promise.all(pending), 2000, { sustained: true }),
      );
      save();
    }
    report.geography = await geographic();
    save();
    report.browser = await browserLab();
    report.passed =
      report.cohorts.every((x) => x.passed) &&
      report.sustained.length === 2 &&
      report.sustained.every((x) => x.passed) &&
      report.geography.passed &&
      report.browser.passed;
  } catch (error) {
    report.problem = error.message;
  } finally {
    save();
  }
  return report;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await certifyPublicProduction();
  console.log(JSON.stringify({ passed: report.passed, problem: report.problem || null }));
  if (!report.passed) process.exitCode = 1;
}
