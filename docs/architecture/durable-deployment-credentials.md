# Durable deployment credentials

Routine frontend and the two protected staging campaigns accept dedicated account API tokens without an expiration, or with a long expiry. Existing short-lived tokens remain supported. The provider-verified token name must match the exact profile, with one allow policy, the immutable Individual Workers Editor permission ID, and only the reviewed Worker UUIDs. Independent inventory credentials and exact-main protected workflow dispatch remain required. Store tokens only in the protected GitHub environment cove-production-release-audit.

| Secret and Cloudflare token name | Exact Worker scope |
| --- | --- |
| COVE_CF_FULL_APP_DEPLOY_TOKEN | cove-app-production |
| COVE_CF_NATIVE_SSR_STAGE_MAINTENANCE_TOKEN | cove-storefront-ssr-staging |
| COVE_CF_CANONICAL_PHASE_STAGE_MAINTENANCE_TOKEN | cove-canonical-phase-readonly-staging and cove-storefront-phase-staging |

Owner, gateway, emergency and ingestion maintenance profiles keep their original expiry restrictions. No direct D1, R2, account-wide Worker, routes or token-management permissions are added.

Cloudflare Worker Editor can deploy a Worker with D1 bindings without direct D1 API permission (https://developers.cloudflare.com/workers/authorization/workers/). Therefore the physical exclusivity audit reports recognized durable deployment profiles separately, but does not exclude them from privileged control-plane identities or certify physical exclusivity while they are active. Deployed writer exclusivity is reported separately from that stronger property. Do not claim that a standing Editor principal cannot introduce a new writer. True physical exclusivity plus durable automation requires a separately isolated deployment account or a provider-enforced capability boundary; a CI check alone cannot enforce it.

After one-time installation, use the existing exact-main protected staging dispatches and full-app candidate upload. Verify actual staging and candidate bindings, tests, production version and live endpoints before promotion. Never log token values or bypass required environment controls.
