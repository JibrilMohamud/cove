# December 14 production workload closeout receipt

PR #1041 passed all 32 workflows and merged at e6838a00457fd2ffc09c7ca5c9f2b6427a517e6c. Its exact CI-tested artifact (run 49269605168, artifact 16740509581, module SHA-256 e9413fed409b9a9d07dc44c85faca9d9fe1d4f855e2c7d51646fddfb65d4f8a9) is active at 100% on owner aaaa66c6-16c6-41f4-9239-e66a1d4797e0. All 65 bindings and runtime settings match 1ab39a4e-81f2-49df-80d5-dbc9c481c8b8; no new flags or authority were enabled. Guest homepage, search, filtering, exact counts, seven facets, and pagination returned expected results. Observed traces 912684876f6eb96325e6acc31a3db343 and 0d481a612129b244fe06b2500604cfee returned HTTP 200, isolated query hits and 538/1209 ms TTFB. This does not satisfy full production latency certification.

## Target-only schema preparation

Applied the reviewed target migrations 0005 and 0007 to the independent relational catalog (14 successful statement receipts) and 0003 to the reader state database (11 successful statement receipts). The existing catalog build receipt and summary remained byte-identical; its refresh checkpoint is idle, lease 0, delta guard empty. The original reader cutover receipt is unchanged, activity candidate is inactive and has zero rows. No canonical migration, hold, seal, or feature activation occurred. Source tables reading_sessions and reading_goals were empty at inspection, not authorization for cutover. Source revision remained 0. Recheck all conditions before any later activation.

## Observed query-plan defect

On the live independent catalog, the actual production taxonomy query planned category/language facets from all memberships and probed an automatically indexed candidate. Forcing the existing candidate to drive indexed dimension lookups preserves exact group semantics, including DISTINCT counts and ordering. Read-only direct D1 comparison of the exact production SQL and replacement returned byte-identical count and facet rows for adventure fiction (8,918; 746,017 to 266,040 rows read; 320.1853 to 281.8435 ms), nonfiction (41,140; 1,392,439 to 1,178,727; 3453.8021 to 933.191 ms), and romance fiction (3,158; 617,919 to 95,303; 283.1633 to 95.6775 ms). These are individual SQL observations, not latency percentiles or deployed HTTP measurements. This PR's facet change is not the currently active module. Retain full regression and deployment acceptance gates.

## Remaining gates

Native hosted mutation/restart acceptance is not verified; the prior invocation was blocked. Do not activate incremental refresh or reading activity or install primary migrations until the reviewed release prerequisites are met. Structural catalog mutations still use bounded full rebuild and canonical fallback. Residual state and authenticated customer/capacity certification remain outstanding. Production receipt is not approval to weaken rights or commerce gates.
