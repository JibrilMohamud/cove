# Cove release performance policy

The executable authority is `scripts/performance/canonical-stage-thresholds.mjs`, following PR #966.

| Measurement                   | Strict acceptance limit            |
| ----------------------------- | ---------------------------------- |
| Every required TTFB           | below 1,500 ms                     |
| Cohort of 1–3                 | maximum only                       |
| Cohort of 4–23                | p75 below 650 ms                   |
| Cohort of 24 or more          | p95 below 800 ms                   |
| Sustained 100 requests/second | p95 below 600 ms; p99 below 800 ms |
| Browser lab                   | LCP p75 below 2,500 ms             |

All required requests must succeed, be valid and be counted; drops and missing samples fail. Percentiles use nearest rank. The existing pooled staging load bands additionally require p95 below 650 ms at concurrency 1/4/8 and below 800 ms at 16/32. Isolated valid responses from 800 through 1,499 ms are retained and do not by themselves fail acceptance.

The final campaign measures the public production homepage, two 20-second phases of 2,000 offered requests, and fresh desktop/mobile Chromium contexts. Mobile retains 4x CPU, 150 ms latency and 200,000 bytes/second download. Browser cache is disabled and service workers are blocked. This is lab evidence, not field Core Web Vitals or proof of cold isolates.

Independent geographic HTTP observations originate in Chicago, Los Angeles, Ashburn and Dallas. Record the actual Cloudflare ingress; a city is not a promise that Cloudflare routes to a particular data center. Geographic TTFB includes DNS, TCP and TLS, not just Globalping's post-connect `firstByte` component. Full HTML is validated by the production request and browser campaigns; Globalping returns only a bounded body excerpt. Geographic probes independently require successful HTTPS and the expected HTML representation.

Historical incident reports retain their original measurements and verdicts. Their old 800 ms absolute ceilings are superseded. Retired placement experiments and the five eight-request burst exercise are not independent release gates.
