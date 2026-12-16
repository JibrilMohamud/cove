import { get, Agent } from "node:https";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { createHash } from "node:crypto";
import { cohortTimesPass, sustainedLatencyPass } from "../canonical-stage-thresholds.mjs";
export const arms = ["static", "prepared", "authority", "full"];
export const waitUntil = (at) => sleep(Math.max(0, at - Date.now()));
export function receipt(headers, arm, proof) {
  const h =
    headers instanceof Headers
      ? headers
      : new Headers(
          Object.entries(headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(",") : String(v)]),
        );
  const [version, mode, count, strict, elapsed, sql, reads, digest, ...rest] = (
    h.get("x-cove-proof") || ""
  ).split(",");
  const primary = ["authority", "full"].includes(arm);
  const ray = h.get("cf-ray"),
    colo = ray?.match(/^[a-f0-9]{16}-([A-Z]{3})$/i)?.[1];
  const valid =
    !!colo &&
    version === proof.version &&
    mode === arm &&
    digest === proof.digest &&
    !rest.length &&
    strict === String(Number(primary)) &&
    /^\d+$/.test(count) &&
    [elapsed, sql, reads].every((x) => x && Number.isFinite(+x) && +x >= 0) &&
    (primary ? +reads >= 1 : +reads === 0 && +elapsed === 0 && +sql === 0) &&
    h.get("cache-control")?.includes("no-store") &&
    !h.has("set-cookie") &&
    h.get("content-type")?.startsWith("text/html");
  return {
    version,
    ray,
    colo,
    firstInIsolate: count === "0",
    primary: strict === "1",
    bindingMs: +elapsed,
    sqlMs: +sql,
    rowsRead: +reads,
    valid: !!valid,
  };
}
export function sample(proof, arm, agent) {
  const start = performance.now();
  return new Promise((resolve) => {
    const req = get(
      "https://" + proof.host + "/" + proof.key + "/" + arm,
      { agent, headers: { "accept-encoding": "identity" }, signal: AbortSignal.timeout(5000) },
      (r) => {
        const ttfb = performance.now() - start;
        const hash = createHash("sha256");
        let bytes = 0;
        r.on("data", (chunk) => {
          hash.update(chunk);
          bytes += chunk.length;
        });
        const bodyError = () =>
          resolve({
            ...receipt(r.headers, arm, proof),
            arm,
            ttfb,
            status: r.statusCode,
            ok: false,
            error: "body",
          });
        r.on("error", bodyError);
        r.on("aborted", bodyError);
        r.on("end", () => {
          const info = receipt(r.headers, arm, proof);
          resolve({
            ...info,
            arm,
            ttfb,
            bytes,
            status: r.statusCode,
            reused: req.reusedSocket,
            total: performance.now() - start,
            ok:
              info.valid &&
              r.complete &&
              r.statusCode === 200 &&
              bytes === proof.bytes &&
              hash.digest("hex") === proof.digest,
          });
        });
      },
    );
    req.on("error", (err) =>
      resolve({ arm, ok: false, error: err.code || "transport", total: performance.now() - start }),
    );
  });
}
export async function compare(proof, shard) {
  const rows = [];
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++) {
      const arm = arms[(shard + i + j) % 4];
      const agent = new Agent({ keepAlive: true, maxSockets: 1 });
      for (const warm of [false, true]) {
        const row = await sample(proof, arm, agent);
        rows.push({
          ...row,
          shard,
          i,
          warm,
          responseOk: row.ok,
          ok: row.ok && row.reused === warm,
        });
      }
      agent.destroy();
    }
  return rows;
}
export async function capacity(proof, shard, phase) {
  const start = proof.start + phase * 30000;
  const agent = new Agent({ keepAlive: true, maxSockets: 64 });
  const pending = [];
  for (let i = 0; i < 500; i++) {
    const slot = 4 * i + shard;
    const at = start + slot * 10;
    await waitUntil(at);
    const lag = Date.now() - at;
    const base = { shard, phase, slot, at, lag };
    if (lag > 100) {
      pending.push({ ...base, ok: false, error: "missed" });
      continue;
    }
    pending.push(
      sample(proof, "full", agent).then((row) => ({
        ...row,
        ...base,
        scheduledTtfb: row.ttfb + Math.max(0, lag),
      })),
    );
  }
  const rows = await Promise.all(pending);
  agent.destroy();
  return rows;
}
export function summary(rows, sustained = false) {
  const t = rows
    .map((x) => (sustained ? x.scheduledTtfb : x.ttfb))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const p = (q) => t[Math.ceil(t.length * q) - 1];
  const max = t.at(-1),
    p95 = p(0.95),
    p99 = p(0.99),
    failures = rows.filter((x) => !x.ok).length;
  return {
    count: rows.length,
    failures,
    firstInIsolate: rows.filter((r) => r.firstInIsolate).length,
    median: p(0.5),
    p95,
    p99,
    max,
    pass:
      !failures &&
      rows.length === t.length &&
      (sustained ? sustainedLatencyPass(max, p95, p99) : cohortTimesPass(t)),
  };
}
export function phasePass(rows, phase, start) {
  return (
    rows.length === 2000 &&
    new Set(rows.map((x) => x.slot)).size === 2000 &&
    rows.every(
      (x) =>
        x.phase === phase &&
        x.shard === x.slot % 4 &&
        Number.isInteger(x.slot) &&
        x.slot >= 0 &&
        x.slot < 2000 &&
        x.at === start + 30000 * phase + 10 * x.slot &&
        x.lag >= -2 &&
        x.lag <= 100 &&
        x.arm === "full" &&
        x.primary &&
        x.scheduledTtfb === x.ttfb + Math.max(0, x.lag),
    ) &&
    summary(rows, true).pass
  );
}
