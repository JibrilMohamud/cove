# Native SSR staging #2743

Run 46235317267 tested main `618c4e8cd4b49c72bba21c0f9b245cf47bc8315a`.
Credential admission, all three physical US runner admissions, live binding
checks, browser checks and content correctness passed. Strict latency did not.

| Cohort | Observed failing example          | Timed application/read portion          |
| ------ | --------------------------------- | --------------------------------------- |
| us-a   | First cold TTFB 1211 ms, PDX      | Primary service RPC 565 ms; SQL 57.2 ms |
| us-a   | Later cold first TTFB 894 ms      | Primary service RPC 303 ms; SQL 15.7 ms |
| us-a   | Warm Arabic TTFB 810 ms           | Worker timer 134 ms; SQL 9.9 ms         |
| us-c   | One 16-in-flight TTFB 900 ms, SJC | Worker timer 139 ms                     |

Worker clocks advance with I/O; the difference between external TTFB and a
Worker timer includes unmeasured CPU and transport. It does not identify a
network-only cause. Provider invocation metrics also showed cold CPU above
200 ms. The failed cold example spent most of its measured read interval
outside SQL, on the SSR -> read service -> Cloudflare REST API -> D1 path.

The repair adds a closed `bootstrap({nonce,country,language,ip})` RPC to the
existing primary owner. It runs the same source-controlled anonymous
bootstrap, current primary rights SQL and DTO projection using fresh native
`first-primary` sessions. Every response must have the native primary receipt.
No SQL, database handle, identity, grant, positive rights flag, snapshot or
cross-request book shelf is accepted from the caller. Both ends rate limit.
The private entrypoint rejects HTTP ingress. SSR retains no native D1 binding
and retains the provider-enforced D1 Read service for other requests.

The source/runtime proof runs the actual built SSR Worker and owner class in
workerd, with a closed full-schema SQLite fixture. The fixture substitutes
remote-only D1 receipt metadata explicitly; it is correctness evidence, not
hosted latency or production authorization. It checks 24 rendered books,
trusted country isolation, immediate next-request withdrawal, owner outage,
replica rejection, authentication and mutation denial. A separate test checks
input/receipt forgery, rate-limit ordering and denial of SQL/handle escape.

Owner installation preserves every existing module and immutable-version
binding, default handler, Durable Object export, compatibility setting and
placement. It adds only the private read module/entry wrapper, its explicit
read enrollment flag and its native rate limiter. It performs no DO migration,
rights activation, backend disconnection, schedule change or DNS promotion.
The existing version remains available for rollback.

All existing protected samples and limits remain: three admitted US cohorts,
three independently cold deployments per cohort, all 20 requests per round,
all admitted cohorts passing, unchanged browser gates, concurrency levels and
strict external TTFB below 800 ms. The repair must be certified by the actual
protected run; local fixture timings cannot establish that result.
