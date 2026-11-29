import assert from "node:assert/strict";
import { cohortTimesPass } from "./canonical-stage-thresholds.mjs";
import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { timedHttpsClient, ownerPhaseTiming } from "./timed-https-client.mjs";
import {
  validateHtml,
  nativeFirstPaintProof,
  percentile,
  safeCloudflareRay,
} from "../check-production-storefront-performance.mjs";
const origin = process.env.COVE_SSR_STAGING_ORIGIN;
assert.equal(origin, "https://cove-storefront-ssr-staging.cove-jibrilmohamud.workers.dev");
const token = process.env.COVE_SSR_STAGING_GATE_KEY || "";
assert.match(token, /^[a-f0-9]{64}$/);
const results = [],
  bursts = [];
// Five independent clients, eight genuinely simultaneous requests per client.
// All DNS/TCP/TLS costs are inside the measured intervals. No probe warms a
// connection, no failed sample is replaced, and no request is retried.
for (let burst = 1; burst <= 5; burst++) {
  const client = timedHttpsClient(origin);
  try {
    const rows = await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const started = performance.now();
        let ttfbMs = null,
          status = 0,
          transport = null;
        try {
          const r = await client.get("/", {
            headers: {
              authorization: "Bearer " + token,
              accept: "text/html",
              "accept-language": ["en-US,en;q=0.9", "fr-FR,fr;q=0.9", "ar-SA,ar;q=0.9"][index % 3],
              "cache-control": "no-store",
            },
          });
          ttfbMs = Math.round(performance.now() - started);
          status = r.response.status;
          transport = r.transport;
          const html = await r.response.text();
          const cards = validateHtml(status, r.response.headers.get("content-type") || "", html);
          assert.equal(cards, 24);
          assert.match(r.response.headers.get("cache-control") || "", /no-store/);
          assert.match(
            r.response.headers.get("server-timing") || "",
            /cove_ssr_local_rights;dur=0/,
          );
          assert.ok(nativeFirstPaintProof(r.response.headers), "Native architecture proof missing");
          return {
            burst,
            index,
            status,
            ttfbMs,
            cards,
            cfRay: safeCloudflareRay(r.response.headers),
            transport,
            ...ownerPhaseTiming(r.response.headers),
            error: null,
          };
        } catch {
          return {
            burst,
            index,
            status,
            ttfbMs: ttfbMs ?? Math.round(performance.now() - started),
            cards: 0,
            transport,
            error: "request-or-correctness-failure",
          };
        }
      }),
    );
    results.push(...rows);
    const times = rows.filter((x) => !x.error).map((x) => x.ttfbMs),
      p75 = percentile(times, 0.75),
      p95 = percentile(times, 0.95),
      max = times.length ? Math.max(...times) : null;
    bursts.push({
      burst,
      requests: rows.length,
      valid: times.length,
      p75Ms: p75,
      p95Ms: p95,
      maxMs: max,
      pass: times.length === 8 && cohortTimesPass(times),
    });
  } finally {
    client.close();
  }
}
const pass = results.length === 40 && bursts.every((x) => x.pass);
const artifact = {
  schema: "cove.native-eight-burst-stability.v1",
  pass,
  protocol: "http/1.1",
  connectionCondition: "fresh agent per eight-request burst; no warmup",
  bursts,
  results,
};
mkdirSync("artifacts", { recursive: true });
writeFileSync("artifacts/cloudflare-eight-burst-stability.json", JSON.stringify(artifact, null, 2));
console.log(
  JSON.stringify({
    pass,
    bursts,
    slowest: [...results].sort((a, b) => b.ttfbMs - a.ttfbMs).slice(0, 8),
  }),
);
if (!pass) process.exitCode = 1;
