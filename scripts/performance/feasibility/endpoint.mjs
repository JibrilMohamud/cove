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
export async function preflight({ get, proof, update, record, wait = sleep, gapBudget = 30 }) {
  let gaps = 0;
  const errorCode = (err) => {
    const code = err.cause?.code ?? err.name;
    return /^[A-Za-z0-9_]{1,60}$/.test(code) ? code : "transport";
  };
  async function probe(arm, allowed, stage) {
    const row = { arm, allowed, stage, ok: false, deliveryGap: false };
    let r;
    try {
      r = await get(arm);
    } catch (err) {
      row.error = errorCode(err);
      row.deliveryGap = true;
      record(row);
      return row;
    }
    try {
      row.status = r.status;
      const bytes = Buffer.from(await r.arrayBuffer());
      row.bytes = bytes.length;
      const ray = r.headers.get("cf-ray");
      if (/^[a-f0-9]{16}-[A-Z]{3}$/.test(ray)) row.ray = ray;
      // The synthetic Worker rejects with an empty body. A provider-shaped
      // nonempty 404 without either Worker receipt is not an authority result.
      row.deliveryGap =
        r.status === 404 &&
        bytes.length > 0 &&
        !!row.ray &&
        !r.headers.has("x-cove-proof") &&
        !r.headers.has("x-cove-suppressed");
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
        row.ok = r.status === 200 && row.receipt && row.body;
      }
    } catch (err) {
      row.error = errorCode(err);
    }
    record(row);
    return row;
  }

  // Read-only preflight can repeat delivery attempts, never an observed
  // incorrect response. The shared budget covers every arm and transition.
  // Timed measurements and each mutation remain single-shot.
  async function requireProbe(arm, allowed, stage) {
    for (;;) {
      const row = await probe(arm, allowed, stage);
      if (row.ok) return;
      if (!row.deliveryGap)
        throw Error("authority preflight failed: " + arm + " allowed=" + allowed);
      if (++gaps >= gapBudget)
        throw Error("QA delivery readiness exhausted; inspect preflight.json");
      await wait(3000);
    }
  }
  await requireProbe("static", true, "readiness");
  await requireProbe("prepared", true, "readiness");
  for (const allowed of [true, false, true]) {
    await update(Number(allowed));
    for (const arm of arms.slice(2)) await requireProbe(arm, allowed, "authority");
  }
}
