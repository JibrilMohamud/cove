# Production recovery and protected release handoff

Production owner PR #993 is serving version 7a005079-58be-4c62-9a5d-5e60c00ca72c at 100%. The tested module was verified against its CI SHA-256; all 51 runtime bindings were preserved. The live owner verifier returned 82,247 classified products and healthy scheduled work. The homepage rendered 24 book cards. The manifest retains historical cutover evidence and explicitly distinguishes the prior serving version (available for rollback) from a rehearsed rollback.

The frontend is a separate versioned application. Its old PR-only deployment authorization is replaced by a protected exact-main workflow dispatch that uploads a zero-traffic immutable version. Production traffic is not changed by this workflow. Only a separately verified promotion and real customer smoke tests can complete frontend recovery.

The two staging campaigns previously depended on the same secret while requiring mutually exclusive provider-scoped Worker sets. Each now references its own independent expiring credential, without changing the existing protected environment, D1 read-only checks, exact reviewed SHA, staging gates, test cohorts or thresholds.

Credential provisioning (in the protected GitHub environment; never in repository source or logs):
- COVE_CF_FULL_APP_DEPLOY_TOKEN: Individual Workers Editor, only cove-app-production (e843ee512c4f4dbcabf958700948e62e), expires within two hours.
- COVE_CF_NATIVE_SSR_STAGE_MAINTENANCE_TOKEN: same permission, only cove-storefront-ssr-staging (961673f8a5ed4c26b92dab9d3e3731e8), 90 minutes minimum remaining for campaign, seven days maximum.
- COVE_CF_CANONICAL_PHASE_STAGE_MAINTENANCE_TOKEN: same permission, exactly the canonical phase read/SSR Workers (fbeb848836fc43bb8e45888453ef54c2 and 2e162091770844f189b99c93d13fe28d), 65 minutes minimum remaining, two hours maximum.

Do not reissue standing account-wide Worker write credentials or combine those scopes. The old frontend token expired December 3 and renewal was rejected. No fresh stage-maintenance token was present in the provider inventory. The GitHub connector has no secret-write action; actual upload and protected staging remain blocked until secure provisioning. No authentication or performance gate is bypassed.

Routine Dependabot version upgrades are restricted to compatible changes; major-version migrations remain deliberate engineering work, and security updates remain independent. The observed failing Playwright/axe pairs are excluded, not their regression tests. Rejected optional upgrade PRs retain their historical failures and must not be described as successful runs.
