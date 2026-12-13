# Cove recovery · 2026-12-13

Reviewed main c7b66459967cb0abab21d74e350e9dd841bf00f5 (#1020). Cloudflare served frontend 96f841cb-72c9-4aaa-bac9-32ca89409d80, owner a6be0828-e8e3-47bf-9ebe-15f310dd624c and gateway 25b6a3be-cff4-4fa9-b8c2-15c205121e8b at 100%. Retain rollback and historical runtimeRefresh.

- Canonical 49120073232 passed 152/152, including cold cohorts with p95 of 326, 210 and 466 ms. Native 49120043790 compared the signed-off provider SHA to the historical cutover. Commerce 49119934534 reached direct settings 200 but workerd rejected redirect mode before the deployed settings request. Separate Supabase edge 526 on POST /auth/v1/token at 05:03:28 UTC, DFW ray a6926c2a38c6da38. Certificate cause unresolved.
- Production Chromium showed homepage covers and Persuasion search, detail and empty search. The /store redirect lost page and filters. Direct /?page=2 showed 24 distinct-from-home results. Page 1000 returned 400. Recommendation and event endpoints returned 451. Check these independently of delivery rights.
- This branch fixes the build receipt comparison, Worker redirect handling for auth, preview and audio, catalog navigation, deep paging and count polling. Run protected commerce and both staging workflows against the verified merge, then verify immutable frontend and owner candidates, synchronize the live receipt, and repeat browser and latency checks. Preserve authority isolation.
- Workflow inventory 49119788163 covers 168 definitions. Check scheduled security after 47915212566 and verify licensed music opt-in before any high-throughput intake. Account lifecycle, entitlement and media journeys, full catalog coverage, mobile performance and automatic deployment reconciliation remain open.

## Post-merge validation

PR #1021 merged as a57ed3d73d7572cc149cb1cf62a86881979b348d after 25 successful checks. The original owner and frontend above still serve. Do not promote the obsolete zero-traffic drafts 0a12abd0 or 1331355c. The latter waited for a 1.39–1.76 s exact D1 count on every page. First fetch now requests a deferred total, followed by an exact refresh. US projection had 77,656 eligible metadata rows. This is a market-specific total.

Production baseline 49121674629 passed (p75 235 ms, p95 643 ms). Persuasion opened to Chapter I. A Calendar of Sonnets played and sought with HTTP 206. Guest resume failed in production and passed locally after the tab-scoped fix. The Persuasion playlist was empty. New native SSR 49122390318 and commerce 49122326723 were launched against the merge. Use the latest tested owner artifact and immutable frontend upload, verify the production allocation before writing the new manifest and rerun both protected cohorts.
