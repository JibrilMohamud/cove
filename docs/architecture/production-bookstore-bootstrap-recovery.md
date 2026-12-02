# Production bookstore bootstrap recovery

2026-11-29: the production owner denied storefront bootstrap and page routes while catalog and product detail were available. The frontend then replaced failed bootstrap HTML with a generic HTTP 503 error page.

Emergency owner version: 43d5f2dd-2d5a-488c-b610-309fca5288da, deployment ebb0e496-ad16-407f-9b42-2db6a7a1ae52; rollback version 4da1442f-275c-4706-94f9-7a8b7d51a99a. All 53 bindings and runtime metadata verified identical. The production bundle was patched in place rather than replaced with unreconciled source.

The root page descriptor contains no entitlement data. The bootstrap calls the existing authenticated gateway context handler and quarantine catalog handler in parallel, then the existing recoveryCatalog owner authorization. It filters to authorized zero-price Gutenberg offers with matching currency and stored/on-demand reading state; a missing/mismatched territory or empty authorization set fails closed. The response is private/no-store. No rights or D1 writes or binding changes. This emergency owner delta must be reconciled into typed source before the next owner deployment.

Browser smoke: US homepage 200, 24/24 images loaded, TTFB 2061ms; bootstrap 200, TTFB 1934ms. Not a latency acceptance or full-catalog thumbnail receipt.

The frontend change preserves the navigation shell on a failed bootstrap while retaining HTTP 503 and no-store, so the independent client catalog recovery may run rather than replacing the entire document. It is not a substitute for fixing the owner.
