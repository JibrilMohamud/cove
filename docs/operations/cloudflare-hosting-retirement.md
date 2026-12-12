# Cloudflare production hosting; Vercel retirement

Production hostnames `www.covereads.com` and `covereads.com` are attached to
`cove-app-production` as native Worker custom domains. Cloudflare-managed
DNS records replaced the previous Vercel CNAME targets; the temporary
Worker routes are removed. The apex continues to redirect to the canonical
www host. The frontend retains its private owner service bindings and does
not acquire a D1 or R2 binding.

Production owner version `d4da3b11-d487-43a3-9518-a2987da84730` uses the
same verified application module as its predecessor, drops the two retired
audio URLs, and changes `FORE_PUBLIC_URL` to the canonical Cloudflare domain.
All other bindings are inherited, including the single primary D1 owner.
General audio compute remains paused. The protected BioSync GitHub workflow
uses Cloudflare directly, and the portable direct Python adapter retains
budget admission and durable job leases. The general audio ingestion compute
host is not yet provisioned or live-certified.

The Vercel project was retained for account-level cleanup, not as an origin.
The source `vercel.json` is a retirement guard only; all Git deployments
are disabled and the Vercel Services/Queue packaging is removed. Historical
deployment documentation and compatibility checks are not active deployment
instructions. Project deletion or Git disconnection must be performed through
authorized Vercel account controls. Do not reattach production domains or
enable preview builds there.
