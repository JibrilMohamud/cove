# Consolidated production owner — operational receipt

The production cutover was executed on November 29, 2026. The machine-readable authority is [release-deployment.json](release-deployment.json). This is a physical ownership receipt, not commercial release approval.

## Active deployment

Initial cutover source: `4e81853d2f91a3b2440dc743916a6d18326ba072` (PRs #969 and #970). Active owner reliability source: `04b34e46fcf776682a30877683c58d19009a63fb` (PR #972).

| Role                         | Serving version at 100%                | Physical authority                                                                                           |
| ---------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Legal and persistence owner  | `96d56efa-20e2-4175-a0b8-9e2f34b1c1ad` | Existing primary D1 and legal object namespace; separate literary database preserved                         |
| Persistence gateway          | `25b6a3be-cff4-4fa9-b8c2-15c205121e8b` | Private named business owner plus inherited authentication digest; no D1, R2, Stripe or legal object binding |
| Canonical read-only service  | `f252025f-04c4-4e71-a9e9-134ee3f4c6c3` | Existing read-only API identity, no native primary binding                                                   |
| Aggregate readiness verifier | `0588b64b-8935-4a14-8423-14b257083bb7` | Named read-only owner entrypoint; no maintenance control or D1 binding                                       |

Primary database `4bd657ac-8789-403e-a28c-93aba8d0a989` and legal namespace `83d7eadf3957436389a7b072120a9829` were preserved. The immutable deployed owner and gateway module bytes match the native-tested artifacts. Their SHA-256 values are in the manifest. No customer data, namespace, payment record or rights history was replaced.

All seven original business schedules completed through the owner and are now installed there, alongside its existing hourly literary-budget schedule. The legacy backend has no schedules. The daily refund queue was genuinely empty; the production check observes that state without inventing provider work. A future pending refund fails explicitly until its provider execution is enrolled.

The exact owner/gateway artifacts passed native workerd tests across all 95 migrations, including real native service bindings, all seven schedules with Stripe configuration present, account/sync/reader/preference persistence, replay and denied unknown scopes. This does not establish production positive commerce enrollment.

## Legal classification and customer boundary

The canonical owner captured all 82,247 actual products in 161 bounded pages and published a durable all-deny classification. Unknown and future scopes default to denial. Independently authorized positive scopes: **zero**. No pre-existing grant row, catalog source label or synthetic QA permission was promoted to legal evidence.

The activated owner supports the enrolled nonauthorizing customer/account routes and explicit denial/refund operations. Catalog, positive fulfillment, publication and ordinary commercial routes remain unavailable until independent positive authority and production consumer enrollment exist. The public website redirects to `https://www.covereads.com`, which still uses the existing frontend deployment.

The aggregate `/readiness` endpoint reports `positiveAuthorityReady=false`, production commerce `enabled=false`, Stripe LIVE configuration present, and `no_completed_live_fulfillment_refund_witness`. The all-deny baseline is operational, but it is not a usable commercial catalog or evidence that the core purchase/reader/listener journeys pass.

## Authority retirement

These exact obsolete account authorizations were verified absent in the complete provider account-token inventory:

- Cove GitHub Deployments (already absent at the start of this execution).
- COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN.
- Cove Protected Worker Version Upload.
- COVE_CF_PROD_MAINTENANCE_TOKEN.
- Cove bounded consolidated cutover 20261129 (temporary three-script credential, revoked after cleanup and rollback).

After the last revocation, the provider returned 13/13 account tokens and zero known primary/deployment/token-administration mutation capabilities. Necessary unrelated and bucket-scoped R2 identities and read-only credentials remain intact. This account inventory alone does not prove user-principal coverage; the protected independent audit re-resolves that evidence.

Version preview URLs were disabled on all 474 Cove Workers. API custom-domain previews were disabled, preserving the existing production hostname and stable workers.dev routing. The two existing Cove custom domains both report previews disabled. This closes an inactive historical version path that an active-allocation-only binding audit would miss. The independent audit now checks every script's preview configuration and rejects unknown or enabled previews.

Detached Commons migration had already passed (`46110413087`, 250 objects verified), as had hosted credential replacements (`46094109287`); neither migration was repeated. Dedicated QA-account D1/R2/deployment authority remains isolated from production.

## Cleanup and rollback

The temporary controller was removed from the serving owner. Only its private, expiring, denial-only capture and fixed-schedule execution functions were used during cutover; no generic SQL or positive-grant execution was exposed. The readiness verifier is now read-only.

The production rollback rehearsal activated owner `fa444bda-f930-408c-966a-b69510b6717e` and gateway `189125c0-3f07-470b-9280-a3869fef4017`, verified the 82,247-product quarantine remained intact, and restored the intended active pair at `2026-11-29T14:15:49.274Z`. Both gateway versions have no D1 binding; both owner versions preserve the same legal namespace. Historical direct-bound backend versions are not valid rollback targets.

## Final campaign

`cove-final-release-certification` dispatches the protected independent writer audit, existing paid-owner/commerce/BioSync/rollback children, aggregates evidence, observes actual production legal/LIVE readiness and runs performance last. It requires no standing production mutation token. Statistical thresholds are centralized in the PR #966 evaluator.

The production deployment manifest is complete for the quarantined physical cutover. Commercial release remains **NO-GO** in this historical cutover evidence: positive legal evidence and production commerce/consumer enrollment are absent, and public customer-journey, reliability and final geographic/load/LCP acceptance remain unproved. A green isolated TEST campaign cannot substitute for these production requirements. The final campaign requires protected Stripe TEST settlement and authenticated browser fulfillment/refund/revocation evidence, together with actual production commerce enrollment and LIVE configuration. A genuine LIVE round-trip observation remains separately reported, not a release prerequisite; never manufacture a charge or refund to obtain it.

## Post-cutover catalog reliability correction

The subsequent live log review found recurring five-minute ingestion failures. The old ingestion cursor retained a provider timeout, and the ordinary path could still attempt positive catalog normalization while all scopes were quarantined. Native testing now forces a due failed cursor and verifies that the quarantined owner holds positive ingestion before any external catalog request, preserves its retry cursor and failure history, and completes health/cache work. Each owner slot persists a separate `catalog-positive-ingestion` hold receipt. Positive ingestion is explicitly unavailable, not certified as having run. Independent negative withdrawal/refund commands remain admitted and every unverified scope remains denied.

Public status must report storefront and downloads unavailable in quarantine, with new publication paused; responding D1 configuration alone cannot advertise operational customer access. The aggregate readiness port also reports this hold. `update-quarantined-owner.mjs` performs a reviewed owner-only code refresh, inherits every opaque binding from the immutable active version, keeps schedules and the gateway unchanged, exercises two equivalent safe owner versions, and restores the previous safe owner if readiness verification fails.

The independent physical audit also rechecks the reviewed manifest with its separate metadata and account-inventory read credentials, including actual safe rollback bindings and the unchanged legal object namespace. This deployment preflight reports commercial readiness separately; a physical-audit pass cannot convert missing legal authority or LIVE configuration into commercial approval. The final campaign additionally rejects missing/stale/failed durable schedule evidence.

A separate read-only check of the connected Cove LIVE Stripe account on November 29 confirmed charges and payouts enabled, no currently/past-due account requirements, one enabled LIVE webhook at `https://www.covereads.com/api/fore/stripe/webhook`, and zero LIVE PaymentIntents in the complete returned list. Account configuration is ready; genuine payment/fulfillment/refund evidence does not exist. No LIVE charge or provider write was performed. The final campaign also requires the existing complete real-catalog search/filter/browser acceptance in its final performance phase, after substantive proofs and the independent writer audit have completed.

## Activated reliability refresh and independent audit

The independent physical audit [run 46294508496](https://github.com/JibrilMohamud/cove/actions/runs/46294508496) passed with 474 immutable active versions, one primary-bound Worker, zero competing privileged account tokens, verified user-token/principal coverage and disabled version previews throughout the fleet. Its 1,905 read-only requests encountered no rate limits. This is physical exclusivity evidence, not commercial certification.

The reliability source passed all 29 PR workflows before merge. At `2026-11-29T18:46:19Z`, the owner-only refresh activated version `96d56efa-20e2-4175-a0b8-9e2f34b1c1ad`, exercised equivalent rollback owner `a09b3d1c-34f2-496d-aa3e-f9a1a7637b70`, and restored the intended version. The gateway stayed at `25b6a3be-cff4-4fa9-b8c2-15c205121e8b` throughout; that unchanged gateway forms the actually exercised current rollback pair. The earlier byte-identical safe gateway rollback `189125c0-3f07-470b-9280-a3869fef4017` is retained separately in the manifest.

Both deployed modules were compared byte for byte with the exact native-tested artifacts. No binding, namespace, schedule or customer/payment record was changed by this refresh. Its credential allowed editing only the owner and reading only the gateway; it was revoked immediately after verification. The complete provider inventory again contained 13/13 tokens and zero primary/Worker/token-administration mutation credentials.

New readiness reports genuine recent schedule failures until they age out of the 15-minute observation window; historical failures are not deleted or relabeled. The final verifier waits briefly for an ordinary in-flight receipt to complete instead of misclassifying that timing race. Persistent pending work and actual failures still reject readiness. Its final verdict also distinguishes changed deployment metadata from failed legal/commerce/reliability readiness.
