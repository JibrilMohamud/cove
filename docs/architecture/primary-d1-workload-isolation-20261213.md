# Primary D1 workload isolation — December 13, 2026

## Measured baseline

Production owner 14:30–15:00 UTC: 392 completed first-paint requests, median D1 binding 74 ms, p95 190 ms, p99 342 ms, maximum 2842 ms; SQL p99 12.9763 ms. The maximum was a two-statement batch executing 4.3483 ms of SQL. Query Insights in the same window identified 26 popular catalog producer queries consuming 41.8 seconds of SQL and 1,469,381 rows read. This is evidence of competing workload, not proof of the exact queue predecessor.

Read-only production comparison (identical ordered results): US 128 candidates, 3602.5785 → 25.2915 ms, 811263 → 1414 rows read; AU 0 candidates, 380.7573 → 3.8201 ms, 82252 → 6 rows; CA 0 candidates, 6.0877 → 10.3641 ms, 681 → 681 rows. The current search document index has 82,247 USD documents and no AUD documents. Do not invent AUD candidates or change the legal filter to repair the publisher's currency mismatch.

The preceding 24 hours contained 2,827 executions of the old ranked-candidate query, 130,532,525 rows read, and 1,271,331.5 ms cumulative SQL time. The highest-frequency individual query was the music profile fingerprint lookup (42,475 executions). D1 also recorded 5,348 trace span rows, 3,387 metric rows and 5,034 HTTP request rows written by common telemetry statements, plus repeated background leases. The production owner already has Analytics Engine telemetry enabled; trace/audit retention and actor-specific coverage must be checked before further telemetry migration. Do not disable legitimate operations or audit data merely to reduce the metrics.

## Candidate change

- PR #1022 removes navigation-blocking exact counts; preserve its default exact-count API.
- Rank in a bounded materialized subquery, with separate indexed grant/currency existence gates before the ranking work. Retain live rights, suppression, availability and stable tie-breaking.
- Route recovery storefront bibliographic page/count reads through one request-owned first-unconstrained D1 session. The provider may select primary; record actual replica receipts. No SQL or native handle crosses a service boundary. Current market configuration and fresh durable rights decisions remain authoritative; no new write binding or credential.
- Batch unchanged music-profile fingerprint checks by bounded scan page; retain fresh per-record checks and all existing job writes/lease semantics for changed recordings.
- Retain a bounded speculative read only on the current primary localization batch from PR #1023. Do not hedge legal decisions, writes or background jobs.

## Release and remaining isolation

Source/fixture checks are not live acceptance. After exact reviewed owner deployment, verify production serving version and unchanged bindings, actual primary/replica receipts, exact ordered catalog parity including filters, counts and pagination, immediate withdrawal, reader, audio and commerce. Repeat protected native staging and the 100-RPS acceptance. Compare D1 Insights and p95/p99/max during simultaneous ingestion/audio jobs; confirm the costly producer query no longer runs against the primary or legacy deployed copies. Benchmark placement separately with real geography and preserve existing security and performance criteria.

No additional database or queue is provisioned by this candidate. Full workload migration requires inventory of high-frequency writes, durable outbox and idempotent consumers, a read-model publication/rollback design, backfill and parity proof, and independent customer-state/audio storage with ordered updates. No sharding, stale legal decisions, lossy buffering or permission widening is authorized by this document. Test safe metadata-only incident behavior separately before changing the legal-owner readiness fence. Do not declare completion until repeated live acceptance and incident tests pass.
