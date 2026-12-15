# Current-authority edge storefront candidate — December 15

Baseline: main `625568c9721e2cc806e3b39262afa735049f9f67` (the revert of
the independent-bibliography prototype). This is a full storefront candidate,
not a reduced shelf, seed, synthetic payload, or independent metadata release.

## Consistency and boundary

The existing homepage displays **currently authorized** offers and products.
Its deny-first policy includes mutable catalog suppression, market withdrawals,
source and grant denials, pending publication commands, time windows, and
asset integrity. A geographically local positive cache cannot promise immediate
global suppression without a synchronous strongly consistent decision or a
new, explicitly approved publication/consistency contract. Neither a CDN purge,
KV/replica TTL, nor a signed old positive receipt satisfies that requirement.
Do not move authoritative rights state to eventual replicas, relax the policy,
or add primary D1 or privileged owner credentials to the frontend.

This candidate preserves the real private named owner binding and the
singleton legal Durable Object. It removes repeated presentation construction
and HTML transfer, not the necessary fresh authority decision:
- Every eligible anonymous homepage request obtains a nonce-bound receipt from
  the existing private owner. It uses the exact current primary/DO bootstrap
  and verified shelf. No positive rights result or pending promise is cached.
- The receipt contains a digest of the full current DTO, excluding only the
  request timestamp and non-rendered query diagnostic ID/timing. On a miss
  the original interactive renderer runs in a lazy module at the frontend.
  On a hit it reuses byte-identical full HTML from bounded isolate memory
  (16 entries, at most 2 MiB). The response remains no-store. Every hit must
  obtain a fresh matching receipt; stale, invalid, unavailable and denied
  receipts fail closed. The old owner's explicit bodyless unknown-route 404
  alone permits legacy live rendering during a paired rollout/rollback.
- Raw metadata is cached only by the existing owner and scoped to its
  canonical primary binding and fixed US/AU homepage query. Production
  enrollment uses the existing verified catalog-query binding identity.
  A primary transaction checks the catalog revision and current rights
  for the exact prior page IDs. On revision drift the old metadata is discarded
  and the original full page and rights batch runs. Durable vetoes and epoch
  checks still run. No writer, legal decision, offer or asset grant is cached.
  Cold reads use the original two statements plus the revision read in one
  batch. Warm reads use revision + rights, with no page selection or duplicate
  page subquery. A changed revision can require two batches.
- All customer, account, search, checkout, detail and protected media routes
  retain their original live authority paths. The original cover rendering,
  full controls, and quick-save actions are unchanged.

Read-only live inspection confirmed the exact canonical primary, query
database binding and refresh flag, revision zero, and all three revision
triggers on each of the 17 projected tables, including products, editions,
search documents, contributors and asset versions. The canonical schema must
retain these triggers; if that contract changes, disable/review the cache.

## Verification and deployment order

The local full build, typed first-paint tests, actual renderer byte parity,
current withdrawal after a populated cache, replay/denial, separate
language scope, native application topology, and durable-homepage tests passed.
The latter exercise a live grant change without revision drift, catalog
suppression with revision drift, epoch change during a warm read and invalid
primary receipt. Native workerd fixtures exercise the actual built named
entrypoint and edge stage path at 1/4/8/16 concurrent requests. Fixture D1
receipts are substituted; these are correctness tests, NOT production latency.

The candidate config selects the new route; no production deployment has
been made by these source changes. Upload/review the exact paired owner and
frontend artifacts; activate owner first and retain the previous versions.
The protected staging campaign must require the new edge receipt proof, not
accept legacy fallback as evidence for this candidate. Keep all original
performance thresholds and source/authority checks.

Before production acceptance, perform matched cold and warm full-storefront
measurements on the reviewed deployed candidate, recording Ray IDs, actual
ingress and owner/DO colos, service headers, current receipt hit/miss and
primary timing. Compare against diagnostic run 49489956715 and performance
run 49483330372; the old synthetic placement comparison is not a full-path
placement certification. Use independent networks with intended ingress
and identical connection reuse; compare complete request paths and distinguish
originating network from Cloudflare ingress. If considering relocating the
authority, use a separately isolated exact-state clone and confirm the same
deny-first behavior; never move, duplicate or recreate the live singleton
as a performance experiment. The original trace evidence places the live
object in SJC; this is not proof that an alternative placement improves the
full path. Preserve default placement until a real comparison demonstrates
an improvement. The independently observed cached favicon stall and
Cloudflare feedback submission remain a separate provider issue.

No hosted candidate measurement, authority relocation, geography or
production capacity certification is claimed by this commit.
