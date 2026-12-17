import { setTimeout as delay } from "node:timers/promises";

// New per-run gateways can acknowledge individual probes before binding
// propagation finishes. Age starts at deployment, not at the first error.
// This cannot issue or retry a request, or establish a successful receipt.
export async function waitForBindingPropagation(published, now = performance.now(), sleep = delay) {
  const age = now - published;
  if (!Number.isFinite(age) || age < 0) throw Error("invalid_gateway_age");
  if (age < 60000) await sleep(Math.ceil(60000 - age));
}

// Neither provider response bodies nor authentication headers belong in job logs.
let reported = 0;
export function reportBindingFailure(kind, receipt, write = console.error) {
  if (reported >= 4) return;
  reported++;
  write(
    "QA_BINDING_HTTP_500 " +
      JSON.stringify({
        probe: kind === "paid" ? "paid" : "biosync",
        ray:
          typeof receipt.ray === "string" && /^[a-f0-9]{16}-[A-Z]{3}$/.test(receipt.ray)
            ? receipt.ray
            : null,
        ingressMarker:
          typeof receipt.ingressColo === "string" && /^[A-Z]{3}$/.test(receipt.ingressColo),
        bindingMarker: Number.isFinite(receipt.bindingHeadersMs),
        ownerMarker: Number.isFinite(receipt.ownerRouteMs),
        noStore: receipt.noStore === true,
      }),
  );
}
