import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";

const ACCOUNT = "d26430caa63ec55f6612e32f36aca5e9";
const READER = "cove-canonical-phase-readonly-staging";
export const TARGET_REGION = "aws:us-east-1";
const ALLOWED = new Set(["SUCCESS", "INSUFFICIENT_INVOCATIONS", "UNSUPPORTED_APPLICATION"]);

// The API's service record reports whether Cloudflare has actually learned
// Smart Placement. An uploaded mode:smart config is never proof of optimization.
export function summarizePlacementReadiness(payload) {
  const script = payload?.default_environment?.script;
  assert.equal(script?.id, READER, "Unexpected Worker service");
  assert.equal(script?.placement_mode, "smart", "Isolated reader must use Smart Placement");
  assert.ok(script?.handlers?.includes("fetch"), "Reader fetch handler not deployed");
  const rawStatus = script.placement_status ?? script.placement?.status ?? null;
  assert.ok(rawStatus === null || ALLOWED.has(rawStatus), "Unknown placement state");
  return {
    schema: "cove.stage.placement-readiness.v1",
    status: rawStatus ?? "NOT_ANALYZED",
    optimized: rawStatus === "SUCCESS",
    releaseCertified: false,
  };
}

// The database provider reports ENAM; this region is a geographic target,
// not a claim that D1 is hosted inside AWS. Configured placement alone
// never establishes actual latency or a successful release gate.
export function summarizeTargetedPlacement(settings, service) {
  const script = service?.default_environment?.script;
  assert.equal(script?.id, READER, "Unexpected Worker service");
  assert.ok(script?.handlers?.includes("fetch"), "Reader fetch handler not deployed");
  const placement = settings?.placement;
  assert.ok(placement && (!placement.mode || placement.mode === "targeted"));
  const region = placement.region ?? placement.target?.[0]?.region;
  assert.equal(region, TARGET_REGION, "Targeted region drift");
  if (placement.target !== undefined) {
    assert.deepEqual(placement.target, [{ region: TARGET_REGION }]);
  }
  assert.ok(!placement.host && !placement.hostname, "Unexpected placement endpoint");
  return {
    schema: "cove.stage.placement-readiness.v1",
    status: "TARGET_CONFIG_VERIFIED",
    targetRegion: TARGET_REGION,
    optimized: false,
    releaseCertified: false,
  };
}

export async function inspectTargetedPlacement(token, request = fetch) {
  assert.ok(typeof token === "string" && token.length >= 20, "Read-only scope unavailable");
  async function get(path) {
    const response = await request(
      "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT + path,
      {
        method: "GET",
        headers: { authorization: "Bearer " + token },
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      },
    );
    assert.ok(response.ok, "Protected targeted placement read failed");
    const payload = await response.json();
    assert.equal(payload?.success, true);
    return payload.result;
  }
  const [settings, service] = await Promise.all([
    get("/workers/scripts/" + READER + "/settings"),
    get("/workers/services/" + READER),
  ]);
  return summarizeTargetedPlacement(settings, service);
}

export async function inspectPlacementReadiness(token, request = fetch) {
  assert.ok(typeof token === "string" && token.length >= 20, "Read-only scope unavailable");
  const response = await request(
    "https://api.cloudflare.com/client/v4/accounts/" + ACCOUNT + "/workers/services/" + READER,
    {
      method: "GET",
      headers: { authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    },
  );
  assert.ok(response.ok, "Protected placement status read failed");
  const payload = await response.json();
  assert.equal(payload?.success, true, "Protected placement status unavailable");
  return summarizePlacementReadiness(payload.result);
}

if (process.argv[1]?.endsWith("phase-placement-readiness.mjs")) {
  const inspect = process.argv.includes("--targeted")
    ? inspectTargetedPlacement
    : inspectPlacementReadiness;
  inspect(process.env.COVE_CF_WORKERS_METADATA_READ_TOKEN)
    .then((result) => {
      mkdirSync("artifacts", { recursive: true });
      writeFileSync(
        "artifacts/canonical-stage-placement-readiness.json",
        JSON.stringify(result, null, 2) + "\n",
      );
      // Only approved fixed status labels may enter a protected log.
      console.log(JSON.stringify(result));
    })
    .catch(() => {
      console.error("Protected placement readiness audit failed closed");
      process.exitCode = 1;
    });
}
