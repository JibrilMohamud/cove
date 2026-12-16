# Anonymous US homepage feasibility

Run Storefront architecture feasibility on reviewed main. The protected jobs provision and remove a run-specific QA Worker and D1. No production bindings, routes, account sessions, Durable Objects or catalog writes participate. Treat the temporary measurement URL as public. It expires after 25 minutes and serves only synthetic, noninteractive test HTML.

| Path      | Presentation                     | Authority                                         |
| --------- | -------------------------------- | ------------------------------------------------- |
| static    | Prebuilt HTML                    | None                                              |
| prepared  | Cove renderer with bundled shelf | None                                              |
| authority | Prebuilt HTML                    | One first-primary generation and suppression read |
| full      | Cove renderer with bundled shelf | Same primary read                                 |

The first two controls are unsafe for customer traffic. The latter two deny the entire shelf if its generation changes or it is suppressed. The test database models a single compact decision. A production design would still need atomic invalidation on every relevant rights, offer, market and localization change, plus parity and rollback proof. A pass cannot authorize cutover.

The setup receipt pins the deployed version independently of runtime headers and exercises allow, suppress, restore. Runner samples verify the complete body digest. Geographic probes reuse a measurement ID, match unique network and ingress observations and use elapsed time through first byte including connection setup. Their body capture can be truncated. Worker equality checks happen before response construction. A fresh connection does not guarantee a cold isolate. The first request seen in an isolate has a separate flag.

Four GitHub runners each issue 25 requests per second to full in two synchronized 20-second phases. The release policy applies to scheduled time through response headers, including dispatch delay. Raw artifacts retain each runner, scheduled slot, identity, binding and SQL timings and geographic observations. Inspect failed jobs and raw artifacts even if aggregation fails. An incomplete cohort is inconclusive.

Compare prepared against static for rendering cost and authority against static for primary coordination. Confirm the interaction on full. If the static floor fails, inspect transport and measurement first. If adding authority alone breaks the budget, stop before migration and revisit consistency and placement. If only the combined path fails, investigate its measured costs. Repeat successful campaigns before extending the prototype.

Setup reads the account's workers.dev subdomain from Cloudflare and checks the script exposure and deployed version. The runner and geographic jobs reconstruct the same run-scoped host. The preflight artifact records status, Ray ID, body and identity checks, or a transport error code. It excludes request paths and response bodies. A generic outage cannot satisfy the suppression check.

Geography uses a bounded ledger of at most 248 provider requests, including rejected discovery allocations. A measurement ID identifies a probe, not a stable route. Each rotation starts with a measured arm and proceeds only while every response has the same verified client and actual Cloudflare ingress. On drift, preserve the partial rotation, retire that probe selection, and rotate IPv4, IPv6, networks and nearby cities. Never relabel an ingress. Each region must supply at least 56 admitted timed responses and 12 complete four-arm rotations; every admitted response, including off-target observations, remains subject to the latency and identity gates. Every timed HTTP or transport failure remains fatal; only explicit provider non-admission before the first response can consume a discovery slot without becoming a timed sample. Regions progress independently under the shared budget. The report independently reconstructs complete rotations from the raw ledger; no partial rotations may be combined. Exhaustion is inconclusive and fails acceptance. No timed request is retried or silently removed.

Run #6 used a single Chicago client but saw both ORD and CMH. A new probe starts with normal hostname resolution. When its successful destination also belongs to the QA hostname's DNS answers, reuse that address with the original HTTPS Host and TLS server name. Charge the initial DNS time on pinned samples as well. Keep checking the observed destination, Worker receipt and Ray ingress. Address pinning controls one source of variation and cannot force a particular Cloudflare route.

One manual dispatch takes the reviewed main SHA. No regional credentials or separate qualification run are required. Untimed setup shares a bounded readiness allowance across all four arms and suppression transitions. A wrong Worker response still stops setup immediately. Report outcomes distinguish observed violations (FAIL) from missing or misrouted evidence (INCONCLUSIVE). Both block acceptance.
