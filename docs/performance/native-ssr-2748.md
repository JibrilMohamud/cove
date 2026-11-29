# Native SSR #2748: serving-path and request-lifetime repair

Tested source: `3db5a2855a43ea000353dd46f2a31e4a36e2cc11`.
Run: https://github.com/JibrilMohamud/cove/actions/runs/46240426352.
Owner version: `eb477470-1800-42ea-b8b6-b3dbe830b1f0`.

| Cohort     | Evidence                                                                                               | Result                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| us-b / IAD | All three cold 20-request rounds passed; warm p95 175–187 ms; all 60 concurrent responses had 24 books | 4-in-flight max 1004 ms; 16-in-flight max 937 ms                                         |
| us-a / PDX | All three cold rounds passed; browser checks passed                                                    | Concurrent requests 3–60 returned 503; owner logs report hung JavaScript RPC invocations |
| us-c       | No timed deployment                                                                                    | Exact temporary credential had under 40 minutes remaining                                |

The new native owner read was active. The worst IAD 4-in-flight sample had
55 ms of owner bootstrap time, 12.8 ms of SQL, and 482 ms of caller-observed
RPC time. Its external TTFB was 1004 ms. The owner log for the PDX failure
states that the runtime canceled the RPC because it detected hung code.
This is evidence of an unresolved request lifetime, not proof of a D1 quota,
rate-limit, SQL, or token-expiry cause for those PDX responses.

The older lightweight renderer was retained in `storefront-strangler/render.ts`
and `experience.ts`. However, native staging still entered the framework SSR
route. In `server.ts`, the separately certified fast homepage proxy explicitly
excludes staging. Past results for the isolated/owned renderer and current
native framework SSR therefore do not establish the same serving-path result.

## Repair

- Add the existing interactive lightweight renderer to the protected native
  anonymous root path, before framework entry, SEO, account and route loading.
  Cookies, identities, filtered queries, API/reader/account paths and the full
  storefront continue through their existing routes. No customer routing is
  enabled by this staging-only enrollment.
- Keep a fresh, country-bound owner read before any HTML. The existing primary
  rights queries, grant/offer/territory rules, limiter, no-store policy and
  withdrawal semantics remain. No cached grants or complete HTML are added.
- Use a normal fetch invocation on the named private owner binding, and await
  the complete body within that request. No public URL or generic SQL endpoint
  is exposed. The old RPC method remains for rolling compatibility, but new
  staging must use `fetch-v1`; there is no RPC fallback after a failed fetch.
- Upgrade only the private read module. Preserve the original owner module,
  wrapper, secrets, D1/DO bindings, positive-rights flag, schedules, settings and
  default handler. Independently audit the active private transport enrollment.
- Require 90 minutes of verified temporary authorization before starting the
  serialized campaign, retaining every existing per-cohort expiry/scope check.

The build gate inspects the actual lightweight dependency closure and rejects
React/TanStack, account, reader and other heavy dependencies, with a 256 KiB
uncompressed budget. The measured local closure is approximately 115 KiB.
The complete application artifact is still built and checked independently.

Workerd proof covers the framework route, private fetch route and lightweight
route together: 24 live-rights cards, 1/4/8/16 overlap, a deliberately stalled
request alongside a successful request, cancellation followed by a new visitor,
transient failure recovery, next-request withdrawal, replica rejection and
unauthenticated/mutation denial. These use explicit isolated SQLite fixtures;
they do not establish hosted latency. The existing browser suite exercises
search suggestions, save/sign-in navigation, filters, locale, discovery and
other lightweight interactive journeys.

Every protected TTFB limit, cold round, locale, concurrency wave, browser/LCP
check and admitted-cohort requirement remains. The probes additionally require
the explicit lightweight-path marker, so a framework fallback cannot produce
a misleading pass. Actual hosted acceptance remains necessary.
