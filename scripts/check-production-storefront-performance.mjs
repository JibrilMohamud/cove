import {
  cohortTimesPass,
  RELEASE_PERFORMANCE_POLICY,
} from "./performance/canonical-stage-thresholds.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";

// All five supported UI locales are covered by the same strict TTFB gate.
export const requestedLanguages = [
  "en-US,en;q=0.9",
  "es-ES,es;q=0.9",
  "fr-FR,fr;q=0.9",
  "de-DE,de;q=0.9",
  "ar-SA,ar;q=0.9",
];
export const strictTtfbTargetMs = RELEASE_PERFORMANCE_POLICY.maxTtfbMs;

/** Deterministic round-robin order prevents the first cold locale from
 * always being English. No network or private visitor fields are used. */
export function probeSequence(languages = requestedLanguages, rounds = 4) {
  const sequence = [];
  for (let sample = 1; sample <= rounds; sample += 1) {
    const offset = ((sample - 1) * 2) % languages.length;
    for (let step = 0; step < languages.length; step += 1)
      sequence.push({
        language: languages[(offset + step) % languages.length],
        sample,
        sequence: sequence.length + 1,
      });
  }
  return sequence;
}

export function productionOrigin(value) {
  const url = new URL(value);
  assert.equal(url.protocol, "https:", "The production probe requires HTTPS.");
  assert.equal(url.username, "", "Credentials must not be in the probe URL.");
  assert.equal(url.password, "", "Credentials must not be in the probe URL.");
  assert.equal(url.pathname, "/", "Probe URLs must target the site origin.");
  assert.equal(url.search, "", "Probe URLs cannot contain query parameters.");
  assert.equal(url.hash, "", "Probe URLs cannot contain fragments.");
  return url.origin;
}

export function percentile(values, fraction) {
  if (!values.length) return null;
  assert.ok(fraction > 0 && fraction <= 1);
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

export function visibleServerBookCount(html) {
  return (html.match(/class=["']book-card["']/g) || []).length;
}

export function validateHtml(status, contentType, html) {
  if (status !== 200) throw new Error("Unexpected HTTP status: " + status);
  if (!contentType.toLowerCase().includes("text/html"))
    throw new Error("Homepage returned a non-HTML content type.");
  if (html.length > 4_000_000) throw new Error("Homepage HTML exceeded the safety limit.");
  const cards = visibleServerBookCount(html);
  if (cards < 1) throw new Error("Homepage had no server-rendered book cards.");
  return cards;
}

/** Only an exact Cloudflare-generated hexadecimal request trace identifier may
 * enter provider diagnostics. Never retain arbitrary response headers, cookies,
 * request origins, or malformed values. No user/session identity is recorded. */
export function safeCloudflareRay(headers) {
  const value = headers.get("cf-ray") || "";
  return /^[a-f0-9]{16,32}-[A-Z]{3}$/.test(value) ? value : null;
}

/** Estimate the time outside Cove's in-handler timer, including network,
 * platform routing and cold module initialization. Diagnostic only: it is
 * NOT an exact provider CPU/cold-start measurement or a new passing gate. */
export function estimatedOutsideAppTtfbMs(headers, ttfbMs) {
  if (!Number.isFinite(ttfbMs) || ttfbMs < 0) return null;
  const timing = (headers.get("server-timing") || "")
    .split(",")
    .map((part) => part.trim().match(/^cove_total;dur=([0-9]+(?:\.[0-9]+)?)$/))
    .find(Boolean);
  if (!timing) return null;
  const appMs = Number(timing[1]);
  if (!Number.isFinite(appMs) || appMs > 12_000 || appMs > ttfbMs) return null;
  return Math.round(ttfbMs - appMs);
}

/** Inspect complete wire headers, not the capped display-only timing string. */
export function edgeFirstPaintProof(headers) {
  const parts = new Set((headers.get("server-timing") || "").split(",").map((x) => x.trim()));
  return (
    parts.has("cove_native_thin;dur=0") &&
    parts.has("cove_edge_current_receipt;dur=0") &&
    parts.has("cove_backend_owner_primary;dur=0") &&
    parts.has("cove_ssr_local_rights;dur=0") &&
    parts.has("cove_edge_presentation_hit;dur=0") !== parts.has("cove_edge_presentation_miss;dur=0")
  );
}
export function nativeFirstPaintProof(headers) {
  const parts = new Set((headers.get("server-timing") || "").split(",").map((x) => x.trim()));
  return (
    parts.has("cove_native_thin;dur=0") &&
    parts.has("cove_native_ingress;dur=0") &&
    (edgeFirstPaintProof(headers) ||
      (process.env.COVE_EXPECT_EDGE_FIRST_PAINT !== "1" && parts.has("cove_owner_split_ui;dur=0")))
  );
}

/** Native stage accepts the original lean owner or the source-backed
 * recovery owner, but only with the same native ingress, split UI, fresh
 * primary receipt and a positive request-owned D1 call count. */
export function nativeLiveRightsProof(headers) {
  if (!nativeFirstPaintProof(headers)) return false;
  const parts = (headers.get("server-timing") || "").split(",").map((x) => x.trim());
  const has = (name) => parts.includes(name + ";dur=0") || parts.includes(name + ";dur=0.0");
  const metric = (name) => {
    const matches = parts
      .map((part) => new RegExp("^" + name + ";dur=([0-9]+(?:\\.[0-9]+)?)$").exec(part))
      .filter(Boolean);
    return matches.length === 1 ? Number(matches[0][1]) : null;
  };
  const calls = metric("cove_backend_owner_calls");
  if (
    !has("cove_backend_owner_primary") ||
    !has("cove_ssr_local_rights") ||
    !Number.isInteger(calls) ||
    calls < 1
  )
    return false;
  return (
    has("cove_backend_lean") ||
    [
      "cove_backend_recovery_reads",
      "cove_backend_recovery_authority",
      "cove_backend_recovery_total",
    ].every((name) => metric(name) !== null)
  );
}

/** Only allow numeric server timing and known CDN cache labels into diagnostics. */
export function safeProbeTelemetry(headers, ttfbMs, totalMs) {
  const counters = {};
  for (const part of (headers.get("server-timing") || "").split(",")) {
    const match = part.trim().match(/^cove_backend_catalog_(attempts|rows);desc="([0-9]{1,9})"$/);
    if (!match) continue;
    const value = Number(match[2]);
    if (value > (match[1] === "attempts" ? 50 : 100_000_000)) continue;
    counters[match[1] === "attempts" ? "d1CatalogAttempts" : "d1CatalogRowsRead"] = value;
  }
  const timing = (headers.get("server-timing") || "")
    .split(",")
    .map((part) => part.trim())
    .filter((part) => /^cove_(?:[a-z_]+|backend_owner_d1);dur=[0-9]+(?:\.[0-9]+)?$/.test(part))
    .join(", ")
    // Backend phase breakdown plus frontend phases can exceed 200 characters.
    // Retain only sanitized numeric names, with an explicit 650-byte cap.
    .slice(0, 650);
  const cache = (headers.get("x-vercel-cache") || "").toUpperCase();
  const outsideAppMs = estimatedOutsideAppTtfbMs(headers, ttfbMs);
  return {
    ttfbMs,
    totalMs,
    ...(outsideAppMs !== null ? { outsideAppMs } : {}),
    ...counters,
    timing,
    vercelCache: ["HIT", "MISS", "BYPASS", "STALE", "PRERENDER"].includes(cache)
      ? cache
      : "unknown",
  };
}

export function privateStorefrontCacheControl(value) {
  const directives = String(value || "")
    .toLowerCase()
    .split(",")
    .map((directive) => directive.trim());
  if (directives.some((directive) => /^(?:public|s-maxage|max-age=[1-9])/.test(directive)))
    return false;
  return (
    directives.includes("no-store") ||
    (directives.includes("private") && directives.includes("no-cache"))
  );
}

export async function probeHomepage(origin, language, sample) {
  const started = performance.now();
  const response = await fetch(origin + "/", {
    method: "GET",
    headers: {
      Accept: "text/html",
      "Accept-Language": language,
    },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  const ttfbMs = Math.round(performance.now() - started);
  if (response.status !== 200) throw new Error("Unexpected HTTP status: " + response.status);
  const html = await response.text();
  const totalMs = Math.round(performance.now() - started);
  let cards;
  try {
    cards = validateHtml(response.status, response.headers.get("content-type") || "", html);
    // Never stored by a shared cache: "no-store", or for the signed-out home
    // "private, no-cache" (revalidated each load, but allowed in the browser's
    // back-forward cache; see restorableHome in src/lib/native-app-ingress.ts).
    if (!privateStorefrontCacheControl(response.headers.get("cache-control")))
      throw new Error("Storefront HTML was not marked no-store or private, no-cache.");
  } catch (error) {
    // Never retain HTML, cookies or user headers. Preserve aggregate timing
    // so a failed server-rendered shelf remains diagnosable.
    const summary = safeProbeTelemetry(response.headers, ttfbMs, totalMs);
    throw new Error(`${String(error)}; diagnostic=${JSON.stringify(summary)}`);
  }
  // Retain only allowlisted numeric phases even for successful HTML: most
  // slow cold starts still return books, so failure-only telemetry is biased.
  return {
    language,
    sample,
    ...safeProbeTelemetry(response.headers, ttfbMs, totalMs),
    cards,
    bytes: Buffer.byteLength(html),
  };
}

export function evaluateProbes(results, failures) {
  const ttfb = results.map((result) => result.ttfbMs);
  const p75 = percentile(ttfb, 0.75);
  const p95 = percentile(ttfb, 0.95);
  // Require every exact locale/sample pair once; duplicates or omitted
  // requests cannot make a biased or incomplete probe pass.
  const expectedSamples = requestedLanguages.length * 4;
  const unique = new Set(results.map((result) => `${result.language}|${result.sample}`));
  const completeMatrix =
    results.length === expectedSamples &&
    unique.size === expectedSamples &&
    requestedLanguages.every((language) =>
      [1, 2, 3, 4].every((sample) => unique.has(`${language}|${sample}`)),
    );
  const hardFailure = failures.length > 0 || !completeMatrix || !cohortTimesPass(ttfb);
  return {
    p75,
    p95,
    targetMs: strictTtfbTargetMs,
    slowSamples: results.filter((result) => result.ttfbMs >= strictTtfbTargetMs).length,
    failures: failures.length,
    status: hardFailure ? "fail" : "pass",
  };
}

async function main() {
  const origin = productionOrigin(process.env.COVE_PUBLIC_URL || "https://www.covereads.com");
  const results = [];
  const failures = [];
  for (const { language, sample, sequence } of probeSequence()) {
    try {
      results.push({ ...(await probeHomepage(origin, language, sample)), sequence });
    } catch (error) {
      failures.push({ language, sample, sequence, error: String(error) });
    }
  }
  const assessment = evaluateProbes(results, failures);
  const report = {
    observedAt: new Date().toISOString(),
    origin,
    note: "Synthetic runner TTFB is not field Core Web Vitals or a cold-cache guarantee.",
    assessment,
    results,
    failures,
  };
  const artifactPath = path.join("artifacts", "production-storefront-performance.json");
  fs.mkdirSync(path.dirname(artifactPath), { recursive: true });
  fs.writeFileSync(artifactPath, JSON.stringify(report, null, 2) + "\n");

  const lines = [
    "## Production Bookstore performance canary",
    "",
    "This measures synthetic runner time to first response byte, not field LCP/INP/CLS.",
    "Outside-app TTFB includes network, platform and cold init; it does not measure provider CPU.",
    "The request does not forge a storefront rights territory or read customer data.",
    "",
    "| Order | Language request | Sample | TTFB | Outside app (estimate) | Total HTML | SSR books | Vercel cache | Safe server phases |",
    "| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |",
    ...results.map(
      (r) =>
        `| ${r.sequence} | ${r.language} | ${r.sample} | ${r.ttfbMs} ms | ${r.outsideAppMs === undefined ? "n/a" : r.outsideAppMs + " ms"} | ${r.totalMs} ms | ${r.cards} | ${r.vercelCache} | ${r.timing || "none"} |`,
    ),
    "",
    `Result: **${assessment.status}** — strict <${assessment.targetMs} ms per response, ${assessment.slowSamples} slow samples; TTFB p75 ${assessment.p75 ?? "n/a"} ms, p95 ${assessment.p95 ?? "n/a"} ms; ${failures.length} errors.`,
    ...failures.map((f) => `- order ${f.sequence}, ${f.language}, sample ${f.sample}: ${f.error}`),
  ];
  if (process.env.GITHUB_STEP_SUMMARY)
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  console.log(lines.join("\n"));
  if (assessment.status === "fail") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === new URL("file://" + path.resolve(process.argv[1])).href)
  await main();
