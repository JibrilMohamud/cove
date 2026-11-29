import assert from "node:assert/strict";
import {
  compactCanonicalPhaseTiming,
  PROTECTED_EDGE_CONTROLS,
  WAVE_COUNTS,
} from "./verify-canonical-phase-evidence.mjs";
import {
  CANONICAL_STAGE_THRESHOLDS,
  canonicalStageP95Limit,
} from "./canonical-stage-thresholds.mjs";
import {
  capacityHtmlFailureKind,
  safeCapacityFailureTiming,
} from "./strict-capacity-response-diagnostics.mjs";
import fs from "node:fs";
import { performance } from "node:perf_hooks";
import { AsyncLocalStorage } from "node:async_hooks";
import { channel } from "node:diagnostics_channel";
import {
  percentile,
  productionOrigin,
  safeProbeTelemetry,
  safeCloudflareRay,
  validateHtml,
} from "../check-production-storefront-performance.mjs";

// Protected phase staging must cover the full 1/4/8/16/32 release matrix.
// Unrelated staging/canary workflows retain the existing 60-request cap and
// 8/16 control waves. Never add a 32-wave to a customer or shared canary.
// The protected run sends 92 licensed GETs and 40 unauthenticated 401 controls;
// its remaining per-colo budget stays below the staging 180/60s rate cap.
const pairedPhaseControls = process.env.COVE_CANONICAL_PHASE_STAGE_ONLY === "1";
const legacyWaves = Object.freeze([
  { concurrency: 1, requests: 8 },
  { concurrency: 4, requests: 12 },
  { concurrency: 8, requests: 16 },
  { concurrency: 16, requests: 24 },
]);
const waves = pairedPhaseControls
  ? Object.entries(WAVE_COUNTS).map(([concurrency, requests]) => ({
      concurrency: Number(concurrency),
      requests,
    }))
  : legacyWaves;
const total = waves.reduce((sum, wave) => sum + wave.requests, 0);
assert.equal(total, pairedPhaseControls ? 92 : 60, "Unexpected protected capacity sample count");
assert.ok(
  total + (pairedPhaseControls ? PROTECTED_EDGE_CONTROLS : 32) < 180,
  "Never exceed stage's per-colo request rate limiter",
);
const origin = productionOrigin(process.env.COVE_SSR_STAGING_ORIGIN);
const token = process.env.COVE_SSR_STAGING_GATE_KEY;
assert.match(token || "", /^[a-f0-9]{64}$/, "Only protected staging may be load-tested");
assert.ok(
  pairedPhaseControls
    ? origin === "https://cove-storefront-phase-staging.cove-jibrilmohamud.workers.dev"
    : origin === "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev" ||
        origin === "https://ssr-canary.covereads.com",
  "Expanded 32-wave requires exact protected phase Worker; shared/customer origins denied",
);
const thresholds = CANONICAL_STAGE_THRESHOLDS;

// The Node runner itself can queue sockets under 16 in-flight requests.
// Measure this *per request* so an 800ms failure is never falsely attributed
// to Worker compute or D1 query execution. Only numeric times are retained;
// no URL, IP, headers, bearer tokens or request objects enter artifacts.
const probeContext = new AsyncLocalStorage();
const requestSpans = new WeakMap();
channel("undici:request:create").subscribe(({ request }) => {
  const span = probeContext.getStore();
  if (span && request?.origin === origin && request?.path === "/" && request?.method === "GET") {
    span.createdAt = performance.now();
    requestSpans.set(request, span);
  }
});
channel("undici:client:sendHeaders").subscribe(({ request }) => {
  const span = requestSpans.get(request);
  if (span) span.sentAt = performance.now();
});
channel("undici:request:headers").subscribe(({ request }) => {
  const span = requestSpans.get(request);
  if (span) span.headersAt = performance.now();
});
function elapsed(ended, started) {
  return Number.isFinite(ended) && Number.isFinite(started)
    ? Math.max(0, Math.round(ended - started))
    : null;
}
function workerDuration(headers) {
  const match = (headers.get("server-timing") || "").match(
    /(?:^|,)\s*cove_total;dur=(\d+(?:\.\d+)?)/,
  );
  return match ? Number(match[1]) : null;
}

const started = performance.now();
const results = [];
let ordinal = 0;
const languages = ["en-US,en;q=0.9", "es-ES,es;q=0.9", "fr-FR,fr;q=0.9"];

async function fetchOne(concurrency) {
  const sequence = ++ordinal;
  const begin = performance.now();
  let httpStatus = 0;
  let firstByteMs = null;
  let cfRay = null;
  let observedWorkerMs = null;
  let failureKind = "network-or-timeout";
  let failurePhases = [];
  const span = {};
  try {
    const response = await probeContext.run(span, () =>
      fetch(origin + "/", {
        method: "GET",
        redirect: "manual",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "text/html",
          "Accept-Language": languages[(sequence - 1) % languages.length],
          "Cache-Control": "no-store",
        },
        signal: AbortSignal.timeout(15000),
      }),
    );
    httpStatus = response.status;
    firstByteMs = Math.round(performance.now() - begin);
    cfRay = safeCloudflareRay(response.headers);
    observedWorkerMs = workerDuration(response.headers);
    if (httpStatus !== 200) failurePhases = safeCapacityFailureTiming(response.headers);
    failureKind = "response-body-unavailable";
    const html = await response.text();
    const totalMs = Math.round(performance.now() - begin);
    // Preserve every failure, including successful HTTP 200 with missing
    // live rights or missing cards. Classification changes only diagnostics.
    failureKind =
      capacityHtmlFailureKind(response.status, response.headers.get("content-type") || "", html) ||
      "html-validation-failed";
    if (process.env.COVE_EXPECT_NATIVE_THIN_FIRST_PAINT === "1")
      assert.match(response.headers.get("server-timing") || "", /cove_native_thin;dur=0(?:,|$)/);
    const cards = validateHtml(response.status, response.headers.get("content-type") || "", html);
    assert.ok(cards >= 1);
    failureKind = "private-cache-policy-missing";
    assert.match(response.headers.get("cache-control") || "", /no-store/);
    failureKind = "live-primary-rights-proof-missing";
    assert.match(
      response.headers.get("server-timing") || "",
      /cove_ssr_local_rights;dur=0(?:\.0)?(?:,|$)/,
      "Must query live primary D1 territorial rights; no cached rights/fallback",
    );
    failureKind = "diagnostic-processing-unavailable";
    const timing = safeProbeTelemetry(response.headers, firstByteMs, totalMs);
    const workerMs = observedWorkerMs;
    const clientQueueMs = elapsed(span.sentAt, span.createdAt);
    const sentToHeadersMs = elapsed(span.headersAt, span.sentAt);
    const residualMs = workerMs === null ? null : Math.max(0, Math.round(firstByteMs - workerMs));
    const cfColo = cfRay?.split("-")[1] || "unknown";
    return {
      sequence,
      concurrency,
      status: httpStatus,
      cards,
      ttfbMs: firstByteMs,
      totalMs,
      cfColo,
      cfRay,
      timing:
        process.env.COVE_CANONICAL_PHASE_STAGE_ONLY === "1"
          ? compactCanonicalPhaseTiming(response.headers.get("server-timing"))
          : timing.timing,
      workerMs,
      clientQueueMs,
      sentToHeadersMs,
      residualMs,
      error: null,
    };
  } catch {
    // Never stringify exceptions; browser/HTTP errors might contain credentials.
    return {
      sequence,
      concurrency,
      status: httpStatus,
      cards: 0,
      ttfbMs: firstByteMs ?? Math.round(performance.now() - begin),
      totalMs: null,
      cfColo: cfRay?.split("-")[1] || "unknown",
      cfRay,
      timing: null,
      failurePhases,
      workerMs: observedWorkerMs,
      clientQueueMs: elapsed(span.sentAt, span.createdAt),
      sentToHeadersMs: elapsed(span.headersAt, span.sentAt),
      residualMs:
        observedWorkerMs === null || firstByteMs === null
          ? null
          : Math.max(0, Math.round(firstByteMs - observedWorkerMs)),
      error: failureKind,
    };
  }
}

async function runWave({ concurrency, requests }) {
  const rows = [];
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, requests) }, async () => {
    while (next < requests) {
      next += 1;
      const row = await fetchOne(concurrency);
      rows.push(row);
    }
  });
  await Promise.all(workers);
  return rows.sort((a, b) => a.sequence - b.sequence);
}

// The strict protected phase comparison pairs each REAL licensed cohort
// with an immediately following 401 edge control at the same concurrency.
// These never count as authorized reads, or prewarm the first cold trial.
// Other staging workflows retain their historical 8/16 controls unchanged.
const controlWaves = pairedPhaseControls
  ? waves.map(({ concurrency }) => ({ concurrency, requests: 8 }))
  : [
      { concurrency: 8, requests: 16 },
      { concurrency: 16, requests: 16 },
    ];
const deniedControls = [];
for (const wave of waves) {
  const rows = await runWave(wave);
  results.push(...rows);
  if (pairedPhaseControls)
    deniedControls.push(...(await runDeniedControlWave(wave.concurrency, 8)));
}
const summaries = waves.map(({ concurrency, requests }) => {
  const subset = results.filter((r) => r.concurrency === concurrency);
  const good = subset.filter((r) => !r.error);
  const times = good.map((r) => r.ttfbMs);
  const maxMs = times.length ? Math.max(...times) : null;
  const p95Ms = percentile(times, 0.95);
  return {
    concurrency,
    requests,
    successes: good.length,
    errors: subset.length - good.length,
    p50Ms: percentile(times, 0.5),
    p75Ms: percentile(times, 0.75),
    p95Ms,
    maxMs,
    colo: [...new Set(good.map((r) => r.cfColo))].sort(),
    pass:
      subset.length === requests &&
      good.length === requests &&
      maxMs !== null &&
      maxMs < thresholds.maxTtfbMs &&
      p95Ms !== null &&
      // Higher load may increase p95 but may never breach the hard 800ms gate.
      p95Ms <= canonicalStageP95Limit(concurrency),
  };
});
// Run *after* licensed tests to avoid prewarming the truly cold SSR trials.
// A missing staging bearer must terminate at the route authorization gate
// before D1, server entry, catalog, rights or SSR rendering is invoked.
// These bounded responses provide a same-runner/colo edge dispatch
// baseline; they are NOT counted as successful licensed homepage requests.
async function deniedControl(concurrency) {
  const begin = performance.now();
  const span = {};
  try {
    const response = await probeContext.run(span, () =>
      fetch(origin + "/", {
        method: "GET",
        redirect: "manual",
        headers: { Accept: "text/html", "Cache-Control": "no-store" },
        signal: AbortSignal.timeout(15000),
      }),
    );
    const ttfbMs = Math.round(performance.now() - begin);
    await response.text();
    return {
      concurrency,
      ttfbMs,
      status: response.status,
      colo: (response.headers.get("cf-ray") || "").match(/-([A-Z]{3})$/)?.[1] || "unknown",
      clientQueueMs: elapsed(span.sentAt, span.createdAt),
      sentToHeadersMs: elapsed(span.headersAt, span.sentAt),
      denied:
        response.status === 401 && /no-store/.test(response.headers.get("cache-control") || ""),
    };
  } catch {
    return {
      concurrency,
      ttfbMs: Math.round(performance.now() - begin),
      status: 0,
      colo: "unknown",
      clientQueueMs: elapsed(span.sentAt, span.createdAt),
      sentToHeadersMs: elapsed(span.headersAt, span.sentAt),
      denied: false,
    };
  }
}
async function runDeniedControlWave(concurrency, requests) {
  const rows = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, requests) }, async () => {
      while (next < requests) {
        next += 1;
        rows.push(await deniedControl(concurrency));
      }
    }),
  );
  return rows;
}
if (!pairedPhaseControls) {
  for (const { concurrency, requests } of controlWaves) {
    deniedControls.push(...(await runDeniedControlWave(concurrency, requests)));
  }
}
const controlSummaries = controlWaves.map(({ concurrency, requests }) => {
  const rows = deniedControls.filter((x) => x.concurrency === concurrency);
  const times = rows.map((x) => x.ttfbMs);
  return {
    concurrency,
    requests,
    denied401: rows.filter((x) => x.denied).length,
    p50Ms: percentile(times, 0.5),
    p95Ms: percentile(times, 0.95),
    maxMs: times.length ? Math.max(...times) : null,
    colo: [...new Set(rows.map((x) => x.colo))].sort(),
  };
});
const controlsSecure =
  deniedControls.length === (pairedPhaseControls ? PROTECTED_EDGE_CONTROLS : 32) &&
  deniedControls.every((x) => x.denied) &&
  controlSummaries.every((s) => s.requests === s.denied401);
const passed = summaries.every((s) => s.pass) && controlsSecure;
const artifact = {
  status: passed ? "pass" : "fail",
  total,
  testedConcurrency: waves.map((w) => w.concurrency),
  thresholds,
  elapsedMs: Math.round(performance.now() - started),
  summaries,
  results,
  // Statically reviewed cohort-by-cohort 401 checks, not cold prewarm or rights grants.
  pairedPhaseControls,
  // Metadata only: no request addresses, credentials or response bodies.
  deniedControls,
  controlSummaries,
};
fs.mkdirSync("artifacts", { recursive: true });
fs.writeFileSync(
  "artifacts/cloudflare-concurrency-performance.json",
  JSON.stringify(artifact, null, 2) + "\n",
);
const report = [
  "## Protected Cloudflare SSR concurrency gate",
  "",
  "Read-only, rights-authoritative full homepage HTML; HTTP 200 + cards + no-store required.",
  "Staging only, no user traffic replay or borrowed credentials. The slowest sample counts.",
  "Concurrency is in-flight request count, NOT active users or guaranteed worldwide throughput.",
  "",
  "| Concurrency | Requests | Valid | p50 | p75 | p95 | Max | CF colos | Gate |",
  "| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
  ...summaries.map(
    (s) =>
      `| ${s.concurrency} | ${s.requests} | ${s.successes} | ${s.p50Ms ?? "n/a"} ms | ${s.p75Ms ?? "n/a"} ms | ${s.p95Ms ?? "n/a"} ms | ${s.maxMs ?? "n/a"} ms | ${s.colo.join(",")} | ${s.pass ? "pass" : "FAIL"} |`,
  ),
  "",
  `Result **${passed ? "pass" : "fail"}** — ${total} bounded requests, no allowed 5xx/429/invalid rights.`,
  "",
  pairedPhaseControls
    ? "Immediately paired same-runner 401 edge controls after each licensed concurrency cohort (no D1 work):"
    : "Same-runner anonymous edge control (authorization must fail closed with HTTP 401; no D1 work):",
  "| In-flight | Requests | Secure denials | p50 | p95 | Max | CF colos |",
  "| ---: | ---: | ---: | ---: | ---: | ---: | --- |",
  ...controlSummaries.map(
    (s) =>
      `| ${s.concurrency} | ${s.requests} | ${s.denied401} | ${s.p50Ms} ms | ${s.p95Ms} ms | ${s.maxMs} ms | ${s.colo.join(",")} |`,
  ),
  `Edge control protection **${controlsSecure ? "pass" : "FAIL"}** — no authorization bypass; excluded from ${total} licensed samples.`,
  "",
  "Failed licensed samples (numeric HTTP status and bounded failure category only; no headers, response bodies or credentials):",
  ...results
    .filter((r) => r.error)
    .map(
      (r) =>
        `sample ${r.sequence}, in-flight ${r.concurrency}, HTTP ${r.status}, kind ${r.error}, TTFB ${r.ttfbMs}ms, colo ${r.cfColo}, phases ${(r.failurePhases || []).join(",") || "none"}`,
    ),
  "",
  "Slowest five samples (validated CF Ray ID, numeric edge vs client diagnostics):",
  ...results
    .filter((r) => !r.error)
    .sort((a, b) => b.ttfbMs - a.ttfbMs)
    .slice(0, 5)
    .map(
      (r) =>
        `sample ${r.sequence}, in-flight ${r.concurrency}, TTFB ${r.ttfbMs}ms, Worker clock ${r.workerMs ?? "n/a"}ms, unmeasured CPU/transport residual ${r.residualMs ?? "n/a"}ms, client queue ${r.clientQueueMs ?? "n/a"}ms, sent-to-headers ${r.sentToHeadersMs ?? "n/a"}ms, colo ${r.cfColo}, CF Ray ${r.cfRay ?? "n/a"}`,
    ),
].join("\n");
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY)
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + "\n");
if (!passed) process.exitCode = 1;
