# December 15 production latency: measured boundaries and gated candidate

## Immutable evidence

Baseline main: `2d47c6b1d33ce4e11225324074cc67158ae035bb`. Production performance
acceptance #10, run 49483330372, failed the 4-request cohort (p75 662 ms) and
all four geographic p75 gates. Sustained capacity was never admitted.
Diagnostic PR #1064 head `02a6bcd94aef8a1482e212434102a3cd000cec1e`, run
49489956715, completed both independent sequential runners.

Artifact 16854976948 (DFW): SHA-256
`81bfd2a6ddc03e454e5cbfe43e7724a65311eddf629a38cdfa1a5c3dc01a67d5`.
Artifact 16855471261 (IAD): SHA-256
`33b46dd84bb17d7f9393d785ded8ebcfb3348c07f954a17f502594cafcb353a7`.
Both archives were downloaded and their digests independently checked.
Nine samples per route per region, 180 observations total; this is not load
certification. Each group mixes fresh and pooled connection observations.

| Route | DFW median/max ms | IAD median/max ms |
| --- | ---: | ---: |
| Minimal | 57.5 / 154.4 | 46.5 / 107.1 |
| Service binding | 63 / 94.9 | 67.9 / 176.8 |
| Synthetic durable object | 57.4 / 235.3 | 78.2 / 206.1 |
| Catalog projection read | 112 / 146.6 | 131.7 / 145.8 |
| Synthetic primary-forced read | 100.4 / 183.8 | 100.6 / 255.7 |
| East placement | 182.7 / 270.2 | 138.6 / 179.2 |
| Smart Placement | 116.2 / 176.3 | 137.9 / 177.7 |
| Synthetic local 71 KB presentation | 58.4 / 149.4 | 42.2 / 109.2 |
| Public cached favicon | 230.5 / 281.5 | 227.7 / 398.8 |
| Actual production homepage | 333.5 / 664.8 | 427.4 / 748.4 |

The minimal and synthetic presentation paths are not actual production
bookstores and do not confer release certification. Placement data concern
synthetic boundary paths, not a complete authority placement migration.
IAD favicon ray a6a3ccb5aa1f05ee-IAD: 398.8 ms TTFB, TLS complete 14.9 ms,
cache HIT, 358 ms cfEdge, 0 cfOrigin, 20 cfWorker. DFW live homepage ray
a6a3cbe1ea7d460b-DFW: 664.8 ms TTFB; service 403 ms, owner handler 180 ms,
reported SQL 3.8 ms. IAD homepage ray a6a3cca47dc6e87f-IAD: 748.4 ms TTFB;
service 472 ms, owner handler 215 ms, reported SQL 6.3 ms.
An anonymized Cloudflare product feedback submission was accepted:
224d590d-0ff1-4d10-871c-55c021e800d2. This is not a support case or an RCA.

Live queue inspection: cove-ops-http-buffer-v1 and its DLQ showed zero
unacknowledged messages; consumer is max concurrency one, batch 30, retries
three, 10-second retry delay. Audio queue and DLQ also showed zero backlog,
but no consumer was attached to those two queues. Point-in-time metrics
do not prove capacity. Owner has eight schedules. During diagnostic window,
trace 94bd0a24411971f5aa9c2513abc4bb06, 07:40:08.871 UTC, reported 6093 ms
durable invocation wall and 16 ms CPU; individual recorded D1/fetch spans
were under 151 ms. This does not establish that the schedule blocked a
customer request. Inspect the remaining async work and test concurrent
scheduled load before asserting isolation.

## Candidate boundary and policy

A single owner remains authoritative for account state, distribution, offers,
checkout, protected media, revocation, and immediate suppression. No second
primary binding or write credential is introduced. Existing live homepage
path remains the default. The new candidate is a separate, explicitly
labeled independent bibliography, not a live stock/availability snapshot.
Only a separately reviewed publication record that may remain visible
independent of distribution withdrawal AND does not require runtime
bibliographic suppression is eligible. Do not infer this from a Gutenberg
grant or a healthy replica. A live catalog record whose metadata must vanish
immediately remains on the existing authoritative path. A TTL, a signed stale
receipt, a static release, and eventual invalidation do not guarantee
instantaneous global suppression.

The source publication manifest defaults to empty. The builder refuses
unreviewed, malformed, partial, duplicate, cross-market, or rights-bearing
records and requires an approval file whose bytes match the recorded hash
and whose record digests match all exact records. A hash checks integrity;
it does not manufacture owner approval. Approval provenance must be verified
by the release reviewer. The feature must stay disabled until a real approved
manifest exists and product behavior is reviewed, including the separate
current bookstore route, actual book links, localized controls and cover
presentation. This prototype renders title/byline text and deliberately does
not claim current offers or rights or reproduce unapproved cover artwork.
Never enroll it just to pass a latency benchmark.

The immutable generated module is deployed alongside the native ingress; the
runtime uses no asset, owner or D1 call on eligible anonymous first paint.
Only the original ingress rate limiter is invoked. It emits its own proof,
not fake live-primary or owner proof. Unenrolled or unsupported requests
retain the original live storefront, including cookie-bearing requests.
No acceptance thresholds or previous primary proof rules are changed.

Client retries now share their original deadline, respect cancellation in
backoff, refuse automatic unhinted 429 and unreadable 401/403 replay, and
jitter default retries. No automatic mutation replay. The frontend also
separately reports limiter and outside-service in-handler clock components;
Cloudflare invocation traces and network residuals still need matching Ray
IDs and controlled full frontend tracing. Do not attribute the unexplained
residual entirely to CPU, cold initialization or network without evidence.
