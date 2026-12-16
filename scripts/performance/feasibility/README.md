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

## Dedicated regional qualification (replaces volunteer geographic probes)

The live workflow uses four operator-controlled Linux hosts, one each for ORD, LAX, DFW and IAD. No Cloudflare colo is inferred from a host's city. The actual response Ray ID must prove the requested ingress on every request. Use a provider with an actual local egress network in each metro; verify that its routing qualifies before depending on it. Do not reuse a single central proxy or VPN.

Provision a non-root measurement account with Node.js 22, independent SSH host keys, key-only access, and outbound HTTPS. Restrict inbound SSH to the approved measurement controller/network where feasible. No production credentials or repository checkout are needed on these hosts. Disable SSH agent forwarding, port forwarding and PTY access for the measurement account. The controller pins the independently obtained ED25519 host key, never trusts first use, and sends only the synthetic, short-lived QA shelf proof.

In the protected `cove-production-release-audit` environment, configure the secret `COVE_GEO_SSH_CONFIG` as a JSON array of four objects. Each object contains `colo` (ORD/LAX/DFW/IAD), `host` (DNS name or IPv4 address), `port` (integer), `user`, `family` (4 or 6), `hostKey` (the verified public SSH key including its ssh-ed25519 prefix), and `privateKey` (the dedicated OpenSSH private key, JSON-escaped). Never commit credentials. Distinct host addresses and host keys are mandatory.

Dispatch Storefront architecture feasibility with the exact reviewed main SHA and mode `qualify`. This provisions only the temporary synthetic fixture, measures 32 fresh direct HTTPS requests per region in two windows separated by at least 60 seconds, preserves receipts and cleans up. No capacity campaign is scheduled. A successful qualification is scoped to the exact SHA and fleet identity and expires after 24 hours. A qualification is not a production certificate.

Only then dispatch mode `campaign`, providing the successful qualification run ID and the same reviewed main SHA. Admission independently retrieves the qualification artifact and checks its GitHub workflow provenance, age, source, fleet identity and raw measurements. The new QA endpoint is measured again (56 requests / 14 matched rotations per region) before scheduling the unchanged four-runner capacity test. Failure to acquire the regional evidence prevents capacity execution. There is no fallback to Globalping or retries of timed requests.

The report labels outcomes PASS (all applicable evidence and thresholds satisfied), FAIL (observed HTTP, body, authority or latency violation), and INCONCLUSIVE (routing, transport, provisioning or evidence gap). Both non-PASS outcomes block certification. Inspect report.json and raw regional.json. The legacy Globalping collector remains only for historical regression coverage; its result cannot admit the protected campaign. Qualification PASS and isolated campaign PASS do not certify production catalog, workload or customer-path performance.

Operational prerequisite: four actual regional hosts and the protected secret must be provisioned by an authorized infrastructure administrator. The repository changes alone do not create external VMs or establish their actual routing.

### Setup readiness and fleet admission

Run 49722374686 returned a nonempty HTTP 404 without a Worker receipt on the
authority arm after static readiness succeeded. The bounded untimed preflight
now distinguishes provider-shaped delivery gaps from incorrect Worker
responses across all arms and transitions. Every delivery attempt is retained.
Mutations and timed requests are never replayed; an observed wrong body,
identity, application rejection or suppression response still fails immediately.

The explicit `setup-check` dispatch mode exercises the isolated Worker, D1,
endpoint, suppression and cleanup without regional host credentials. It is
only setup evidence, not geographic qualification or architectural feasibility.
The default `qualify` mode requires successful pinned SSH and Node 22+
connectivity checks for all four configured hosts before any QA provisioning.
No regional fleet is silently inferred from an empty secret. Both qualification
and campaign must still pass actual ingress and latency checks.
