import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { receipt, arms } from "./measure.mjs";

// Both sides reconstruct the exact run-scoped hostname. The suffix comes
// only from the QA account control plane, never from a workflow input.
export function hostname(run, attempt, subdomain) {
  assert.match(run, /^\d{8,15}$/);
  assert.match(attempt, /^[1-9]\d{0,2}$/);
  assert.match(subdomain, /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
  return "cove-shelf-qa-" + run + "-a" + attempt + "." + subdomain + ".workers.dev";
}
export async function preflight({ get, proof, update, record, wait = sleep }) {
  async function probe(arm, allowed) {
    const row = { arm, allowed, ok: false };
    try {
      const r = await get(arm);
      row.status = r.status;
      const bytes = Buffer.from(await r.arrayBuffer());
      row.bytes = bytes.length;
      const ray = r.headers.get("cf-ray");
      if (/^[a-f0-9]{16}-[A-Z]{3}$/.test(ray)) row.ray = ray;
      if (!allowed) {
        row.ok =
          r.status === 503 &&
          bytes.length === 0 &&
          r.headers.get("x-cove-suppressed") === proof.version + "," + arm &&
          r.headers.get("cache-control") === "no-store";
      } else {
        const info = receipt(r.headers, arm, proof);
        row.identity = info.version === proof.version;
        row.receipt = info.valid;
        row.body =
          bytes.length === proof.bytes &&
          createHash("sha256").update(bytes).digest("hex") === proof.digest;
        row.ok = row.status === 200 && row.receipt && row.body;
      }
    } catch (err) {
      const code = err.cause?.code ?? err.name;
      row.error = /^[A-Za-z0-9_]{1,60}$/.test(code) ? code : "transport";
    }
    record(row);
    return row.ok;
  }
  // Only readiness is retried. Timed samples and suppression transitions are single-shot.
  for (let i = 0; ; i++) {
    if (await probe("static", true)) break;
    if (i === 29) throw Error("temporary endpoint unavailable; inspect preflight.json");
    await wait(3000);
  }
  assert.ok(await probe("prepared", true), "prepared HTML mismatch");
  for (const allowed of [true, false, true]) {
    await update(Number(allowed));
    for (const arm of arms.slice(2))
      assert.ok(
        await probe(arm, allowed),
        "authority preflight failed: " + arm + " allowed=" + allowed,
      );
  }
}
