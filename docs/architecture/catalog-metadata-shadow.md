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
