// This standalone module is streamed over an authenticated SSH connection.
// Only the run-specific synthetic shelf URL and expected body size are sent.
import { get } from "node:https";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";

const arms = ["static", "prepared", "authority", "full"];
const selectedHeaders = ["cf-ray", "x-cove-proof", "content-type", "cache-control", "set-cookie"];

function sample(proof, arm, family) {
  const start = performance.now();
  return new Promise((resolve) => {
    const req = get(
      "https://" + proof.host + "/" + proof.key + "/" + arm,
      {
        agent: false,
        family,
        headers: { "accept-encoding": "identity" },
        signal: AbortSignal.timeout(5000),
      },
      (res) => {
        const ttfb = performance.now() - start;
        const headers = Object.fromEntries(
          Object.entries(res.headers)
            .filter(([key]) => selectedHeaders.includes(key))
            .map(([key, value]) => [key, key === "set-cookie" ? "present" : value]),
        );
        const base = { arm, ttfb, status: res.statusCode, headers };
        const hash = createHash("sha256");
        let bytes = 0;
        res.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > proof.bytes + 65536) res.destroy();
          else hash.update(chunk);
        });
        res.on("error", () => resolve({ ...base, error: "body" }));
        res.on("aborted", () => resolve({ ...base, error: "body-aborted" }));
        res.on("end", () =>
          resolve({ ...base, bytes, digest: hash.digest("hex"), complete: res.complete }),
        );
      },
    );
    req.on("error", (error) => resolve({ arm, error: error.code || "transport" }));
  });
}

export async function run(proof, family, mode, emit = console.log) {
  if (mode === "check") {
    emit(JSON.stringify({ nodeMajor: Number(process.versions.node.split(".")[0]) }));
    return;
  }
  const windows = mode === "qualify" ? [4, 4] : [14];
  let round = 0;
  for (const [window, count] of windows.entries()) {
    if (window) await sleep(60000);
    for (let i = 0; i < count; i++, round++) {
      for (let j = 0; j < arms.length; j++) {
        const arm = arms[(round + j) % arms.length];
        const row = await sample(proof, arm, family);
        emit(JSON.stringify({ ...row, round, window, position: j, at: Date.now() }));
      }
    }
  }
}
