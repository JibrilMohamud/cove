# Primary contention remediation — 2026-12-15

Incident evidence: 25 Portland overloads, localization failed in all 25; rights
failed in seven. One confirmed speculative primary read started 450 ms after
the original. The 10-second backend peak included one 164,263-row, 5,750-ms
read with no attributable SQL fingerprint. Do not assign its cause to a
scheduled task. The separate Gutenberg status aggregate was identified in
the public-status refresh; its result is discarded under quarantine.

## Candidate
- Remove same-primary speculative reads entirely. Never retry overload.
- For US/AU anonymous first paint, obtain current context and catalog/rights
  in one authority transaction, including metadata revision validation.
  A catalog revision miss can need a second batch. Other markets retain the
  previous non-hedged path.
- Use a bounded localization cache only with a verified current generation;
  no user data, grants, or time-dependent page projections are cached.
  Preserve exact existing localization resolver and fail closed.
- Batch the four synchronous deny-first predicates on homepage candidates;
  preserve live primary rights checks, legacy protected grant/delivery paths,
  and the durable withdrawal clock. This is not a positive grant cache.
- Eliminate unused download count scans and R2 sample under quarantine;
  preserve scheduled status refresh and all other background tasks.
- Emit privacy-safe per-statement SQL hashes, physical binding/role, timings,
  rows and outcomes where the native receipt exposes them. Missing fields
  remain null (including first() receipts). Never record bound values, raw SQL,
  customer content or raw errors. Instrument the first-paint, routed business,
  scheduler, audit queue and literary paths. This is not yet universal
  instrumentation of every raw binding call.

## Activation and acceptance
1. Exact candidate CI, native owner and legal regressions must pass.
2. Apply reviewed additive migration 0093 to the canonical primary using
   the authorized migration path. Verify the singleton epoch/revision and
   all 18 INSERT/UPDATE/DELETE triggers covering the six localization tables.
   Existing canonical writers remain exclusive; do not expose new write access.
3. Deploy the reviewed owner artifact through the guarded owner release
   workflow, with COVE_HOMEPAGE_LOCALIZATION_REVISION_ENABLED=1 in the
   versioned owner environment only after migration verification. Absent flag
   disables reuse, not fresh authority; combined reads still reconstruct context.
   Never enable the flag against an unverified schema. On restore or schema
   replacement, rotate epoch and clear old isolates.
4. Verify actual US/AU storefront responses and the combined timing marker;
   verify cove_homepage_context_v1 hit after a miss and one primary batch
   for unchanged generations. Test language, market and legal changes, and
   fail-closed overload. Do not infer cache activation merely from HTTP 200.
5. Repeat matched geographic cold/warm, concurrent and sustained acceptance
   at original thresholds. Compare actual D1 receipt rows/SQL/binding duration,
   failed operations and external spans. Verify scheduled work stays enabled.
   Provider attribution of the exceptional historical batch is still required.

Rollback: prior reviewed owner artifact, flag disabled. Migration is additive;
do not drop generation triggers during ordinary rollback. No CDN or long-lived
authorization cache, no new public write endpoint, no gate threshold changes.
