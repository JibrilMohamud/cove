import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const slots = ["us-a", "us-b", "us-c"];
const receiptPath = "artifacts/native-ssr-runner.json";
const traceUrl = "https://www.cloudflare.com/cdn-cgi/trace";

// Route-only discovery, independent from the staging Worker. Never retain
// raw trace data (it contains the runner IP), measure catalog speed, send a
// credential, or warm the deployed Worker before the first counted request.
export function parseTrace(text) {
  const country = [...text.matchAll(/^loc=([A-Z]{2})\r?$/gm)];
  const colo = [...text.matchAll(/^colo=([A-Z]{3})\r?$/gm)];
  assert.equal(country.length, 1, "Cloudflare runner country unavailable");
  assert.equal(colo.length, 1, "Cloudflare runner colo unavailable");
  return { country: country[0][1], colo: colo[0][1] };
}

export function verifyReceipts(receipts, identity, cohortResult) {
  assert.equal(cohortResult, "success", "An admitted cohort failed or was cancelled");
  assert.equal(receipts.length, slots.length, "Incomplete runner admission evidence");
  const seen = new Set();
  for (const receipt of receipts) {
    assert.equal(receipt.sha, identity.sha);
    assert.equal(receipt.run, identity.run);
    assert.equal(receipt.attempt, identity.attempt);
    assert.ok(slots.includes(receipt.slot) && !seen.has(receipt.slot));
    seen.add(receipt.slot);
    assert.match(receipt.country, /^[A-Z]{2}$/);
    assert.match(receipt.colo, /^[A-Z]{3}$/);
    assert.equal(receipt.state, receipt.country === "US" ? "passed" : "ineligible");
  }
  assert.ok(
    receipts.some((receipt) => receipt.state === "passed"),
    "No physically US-licensed runner admitted; no performance certification",
  );
}

function identity() {
  const { GITHUB_SHA: sha, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = process.env;
  assert.match(sha || "", /^[a-f0-9]{40}$/);
  assert.match(run || "", /^\d+$/);
  assert.match(attempt || "", /^\d+$/);
  return { sha, run, attempt };
}

async function main() {
  const id = identity();
  const slot = process.env.COVE_NATIVE_SSR_SLOT;
  const command = process.argv[2];
  if (command === "admit") {
    assert.ok(slots.includes(slot));
    const response = await fetch(traceUrl, {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
    assert.equal(response.status, 200);
    const route = parseTrace(await response.text());
    const admitted = route.country === "US";
    fs.mkdirSync("artifacts", { recursive: true });
    fs.writeFileSync(
      receiptPath,
      JSON.stringify({ ...id, slot, ...route, state: admitted ? "admitted" : "ineligible" }),
    );
    fs.appendFileSync(process.env.GITHUB_OUTPUT, "admitted=" + admitted + "\n");
    console.log(JSON.stringify({ slot, ...route, admitted, stageRequests: 0 }));
  } else if (command === "complete") {
    const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));
    assert.deepEqual({ sha: receipt.sha, run: receipt.run, attempt: receipt.attempt }, id);
    assert.equal(receipt.slot, slot);
    assert.equal(receipt.state, "admitted");
    assert.equal(receipt.country, "US");
    fs.writeFileSync(receiptPath, JSON.stringify({ ...receipt, state: "passed" }));
  } else if (command === "verify") {
    const receipts = slots.map((name) =>
      JSON.parse(
        fs.readFileSync(
          path.join(
            "artifacts/native-ssr-admission",
            "native-ssr-runner-" + id.attempt + "-" + name,
            "native-ssr-runner.json",
          ),
          "utf8",
        ),
      ),
    );
    verifyReceipts(receipts, id, process.env.COVE_NATIVE_SSR_COHORT_RESULT);
    console.log(
      JSON.stringify({
        licensedCohorts: receipts.filter((r) => r.state === "passed").length,
        passed: true,
      }),
    );
  } else {
    throw new Error("Unknown runner admission command");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
