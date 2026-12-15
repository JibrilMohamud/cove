# Geographic catalog read activation (Part B)

Candidate based on f60e368f926ce1f8a2f1c320059fca1d500c4e64. Cloudflare inspection 2026-12-15: independent catalog and publication-source primaries are both ENAM, read replication disabled. Enable auto replication only after reviewing and deploying the revision-fenced readers; do not change canonical, reader-state, audio or publication-ledger configuration. Existing direct primary writes and scheduled refreshes remain unchanged. The publication-shadow revision port is advisory and the canonical owner must independently verify the live primary source epoch/revision and rights. The independent relational reader uses one replica-eligible session, verifies the detached revision before and after the page/count/facets, and confirms the live canonical primary receipt. D1 Sessions carry bookmarks within the request automatically; no cross-database or client-supplied bookmark is an authorization credential. Customer writes remain on authoritative paths; do not make a customer account session replica-eligible here.

## Activation / rollback

1. Pass catalog recovery, shadow metadata, workload native acceptance, and the protected legal/customer regression gates on the exact commit. Deploy owner and shadow sync reader with reviewed existing bindings; preserve old artifact receipts.
2. PATCH only D1 bbcc3141-9d92-4799-b30d-9b99d6e5529d and 55b6f6b1-472b-4697-a78d-6dadd1fe49bd read_replication.mode=auto; verify via GET. Confirm no mixed revision under concurrent refresh, stale/suppressed results fall back, exact page/filter/facet/count and full catalog parity across regions, and immediate withdrawal remains enforced by durable owner.
3. Use real logs recovery_catalog_query_hit (reads/replicaReads/clockMs) and catalog_shadow_projection_read (servedByPrimary/servedByRegion/clockMs). A configured replica is not evidence of replica serving. Record observed replica receipts in repeated ORD/LAX/IAD/DFW probes; record fallbacks and total latency. Do not count REST primary SQL as replica proof.
4. If regressions occur, restore mode disabled on those two databases and roll back application/reader versions through the existing protected release mechanism. Reconfirm rights and rollback state; disabling replication is not instantaneous replica deletion.

No live replication or acceptance claimed by this document.
