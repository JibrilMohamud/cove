# Independent catalog metadata shadow

Production-publication-source is physically separate from canonical D1, presently has no bound customer-serving Worker and its publication tables are untouched. This additive, private, generation-scoped shadow copies only non-authoritative Gutenberg bibliographic metadata. No rights, credentials, payment records, identities, EPUB object keys, or authorizing links are copied. Current public cover links are admitted by the existing strict source URL policy. Inactive titles remain marked invisible.

The bounded keyset capture and verification checkpoints permit crash recovery. The second pass compares every copied row against the same closed canonical projection. It is not a transactional point-in-time snapshot; mutations during copying may cause verification failure. A verified shadow is not a serving pointer, and does not establish live API equivalence for facets, FTS ranking, all sort modes, or publication freshness. Do not connect to a production reader until those are implemented and verified, with current suppression and rights enforced. Neither the shadow nor a stale catalog result can authorize access.

The source query uses a rowid seek, with NOT INDEXED and a bounded limit. In live production an equivalent 500-row scan using the planner's default source index read 342,812 rows in 1,378 ms; the corrected keyset read 3,985 in 24.8 ms. This avoids recreating the primary contention being addressed. Keep backfill serialized and bounded; never run it alongside a protected load test.

The live canonical inventory currently totals 82,247 classified products: 77,656 active US, 4,253 active AU, 337 inactive OTHER and one suppressed/inactive US. Metadata-only parity must not force inactive titles into public browsing.

## Production shadow evidence (2026-12-13)

Generation dec13-pr1023 was copied and individually verified against the closed canonical projection: 82,247 rows copied, 82,247 verified, zero mismatch. The independent database is approximately 75.7 MB, with no customer-serving binding. Its two visible market counts match the canonical SQL exactly. All six tested 60-ID popularity-sorted page slices matched exact ID order (US/AU first, middle, final).

| SQL operation | Canonical duration (ms) | Independent duration (ms) |
| --- | ---: | ---: |
| US exact count | 1810.5 | 15.6 |
| US first page | 4.60 | 0.33 |
| US middle page | 991.6 | 4.70 |
| US final page | 1341.9 | 11.04 |
| AU exact count | 39.3 | 0.93 |
| AU middle page | 440.9 | 0.67 |
| AU final page | 823.7 | 1.40 |

These are single SQL measurements, not HTTP performance acceptance. The diagnostic reader admits only a verified explicit generation, US/AU popular ordering and bounded page sizes. The probe returns numeric timings and an ordered-ID digest rather than the catalog itself. This does not enable serving or bypass current rights/suppression. FTS, exact filter/facet parity and a current-generation publication protocol remain required.

## Controlled placement experiment

Six alternating paired Browser Rendering requests used identical source, bindings, generation and page criteria with default and targeted aws:us-east-1 placement. Every paired count, page size and ordered-ID digest matched. Median read-operation interval: 118 ms default / 85 ms targeted; median client TTFB: 256.4 ms default / 279.15 ms targeted. Small sample with repeated measurements and different observed ingress colos; no statistical production-performance or Smart Placement training claim. Both temporary bearer-gated numeric-only Workers were removed and absence confirmed. No customer route or production placement was modified.

## Durable routine HTTP observation buffer

Optional owner-enrolled Queue producer and consumer; only successful anonymous public metadata GET/HEAD requests on a fixed allowlist, with no identity headers/cookies. Existing QA dispatch and all protected/error/identity/financial/rights paths remain direct. All three existing operational rows are persisted in one native owner atomic batch, up to 30 messages / 90 statements. Stable per-event IDs cover redelivery and ambiguous send acknowledgement with direct fallback. Acks occur only after commit, invalid messages retry for DLQ, database failure retries the batch. The consumer is the existing canonical writer, not a second primary binding. No queue resources are attached and the feature remains disabled until reviewed production configuration, exact binding audit, bounded consumer concurrency (1), max batch 30, timeout 5s, retries with delay and DLQ are verified. The release must keep direct audit fallback and SLO readers unchanged; this is buffering rather than physical operational storage migration. Do not enable before actual hosted delivery and rollback tests.


## Revision-fenced synchronization candidate

The added canonical migration is intentionally separate from publication-source migrations:
`scripts/release/catalog-shadow-source-revision.sql` must be applied only by the reviewed canonical owner migration process after schema/trigger and write-amplification tests. It tracks the closed seven-table popular metadata projection transactionally. Changes to unrelated columns do not advance its revision. The independent D1 migration `0003_catalog_shadow_control.sql` creates a singleton publication control and a bounded refresh lease. Old manually verified generations are not automatically published.

`CoveCatalogShadowSource` is a named, private owner entrypoint, disabled by default, authenticated with a dedicated token hash. It accepts only a live-primary revision request or a 500-row keyset page, checks read receipts, and strips unapproved asset URLs. The synchronization Worker has **no canonical D1 binding** and no public route; its only persistent writable binding is the independent publication-source D1. Its target operations remain local and its source service binding accepts no SQL from callers.

A refresh tick is bounded to twenty pages, and the lease is checked before all publication control mutations. Unchanged source revisions renew the heartbeat without recopying. A changed revision immediately invalidates the current pointer when observed and starts a new immutable generation. The existing copy and per-row verification must complete across the same source epoch and revision before atomic publication. Source failures invalidate the heartbeat; an abandoned lease expires; stale or future-dated receipts, unverified generations, and pointer changes during a read are rejected. The private diagnostic reader checks a two-minute freshness budget. It does not authorize anything and is not bound to the customer owner. Source change detection is asynchronous, not immediate withdrawal enforcement; current authority and suppression must still be checked by the canonical owner.

The proposed minute cron is deliberately not configured in the default Wrangler candidate; its default flag is disabled. Hosted enablement requires a reviewed owner bundle and exact binding receipt, target and canonical migrations, a dedicated secret pair, named service binding checks, then activation of the sync flag and minute cron. Never overlap full backfills with protected capacity runs. This full-generation approach does not promise publication during continuous high-frequency ranking or metadata mutations; measure actual change rate and source contention, and implement bounded deltas and safe generation retirement before customer activation. The exact search corpus, all filter and facet relations, complete API response parity, immediate current suppression, current authority enforcement, user-state and audio migrations, and protected multi-run capacity acceptance are not completed by this change.

## Bounded incremental refresh and customer integration candidate

The coalesced source change journal tracks product rowids across all seven projected source relations. Up to 500 affected rowids are read from one closed primary query, including deletion tombstones. A verified active generation can be patched in one target D1 batch, under the existing lease and revision guard. Larger bursts use full verified rebuild; the journal is not a guarantee of progress under arbitrary sustained write rates. Current hosted QA verified 21 triggers, three source mutations, two affected rows, a stable generation and correct title/author/count after deletion. Both temporary databases were removed. Additional write-amplification, replacement-operation coverage, journal/generation retention and full-corpus synchronization tests remain necessary before production migration.

The optional owner customer integration is restricted to the exact supported unfiltered popular/bestselling metadata requests. It requires a private reader service binding, dedicated token, valid generation/freshness receipt, and current primary epoch/revision match. Unsupported filters, search, malformed receipts, or transport errors use the unchanged existing canonical path. Current durable rights authorization still runs after metadata retrieval. The default is disabled: no production serving, migration, or rights change is implied. Full FTS, all filters and facet parity and independent user/audio workloads remain separate release requirements.
