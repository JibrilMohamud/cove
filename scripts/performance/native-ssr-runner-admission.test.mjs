import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { parseTrace, verifyReceipts, slots } from "./native-ssr-runner-admission.mjs";

test("route admission uses physical Cloudflare country and never returns raw trace", () => {
  assert.deepEqual(parseTrace("ip=private\nloc=CA\ncolo=YUL\n"), { country: "CA", colo: "YUL" });
  assert.deepEqual(parseTrace("loc=US\ncolo=IAD\n"), { country: "US", colo: "IAD" });
  assert.throws(() => parseTrace("loc=US\nloc=CA\ncolo=YUL\n"));
  assert.throws(() => parseTrace("colo=IAD\n"));
});

test("acceptance requires one real licensed passing cohort and all receipts", () => {
  const identity = { sha: "a".repeat(40), run: "123", attempt: "1" };
  const receipts = slots.map((slot, index) => ({
    ...identity,
    slot,
    country: index === 0 ? "US" : "CA",
    colo: index === 0 ? "IAD" : "YUL",
    state: index === 0 ? "passed" : "ineligible",
  }));
  verifyReceipts(receipts, identity, "success");
  assert.throws(() => verifyReceipts(receipts, identity, "failure"));
  assert.throws(() => verifyReceipts(receipts.slice(0, 2), identity, "success"));
  assert.throws(() => verifyReceipts([receipts[0], receipts[0], receipts[2]], identity, "success"));
  assert.throws(() =>
    verifyReceipts(
      receipts.map((r) => ({ ...r, country: "CA", state: "ineligible" })),
      identity,
      "success",
    ),
  );
  assert.throws(() =>
    verifyReceipts(
      [{ ...receipts[0], state: "admitted" }, ...receipts.slice(1)],
      identity,
      "success",
    ),
  );
  assert.throws(() =>
    verifyReceipts([{ ...receipts[0], attempt: "0" }, ...receipts.slice(1)], identity, "success"),
  );
});

test("protected diagnostics require the final settled deployment, not just geographic admission", () => {
  const source = readFileSync(".github/workflows/cloudflare-native-ssr-staging.yml", "utf8");
  const stage = source.slice(source.indexOf("  deploy-staging:"));
  const preflight = stage.indexOf("Preflight exact native SSR maintenance authority");
  assert.ok(preflight >= 0 && preflight < stage.indexOf("npm ci"));
  const ready = stage.indexOf('echo "ready=true" >> "$GITHUB_OUTPUT"');
  assert.ok(ready > stage.indexOf("node scripts/wait-cloudflare-native-deployment.mjs"));
  assert.ok(ready < stage.indexOf("node scripts/check-cloudflare-ssr-staging.mjs"));
  // Check each retained diagnostic independently, not a stale count of steps.
  const steps = stage.split(/^      - /m).slice(1);
  for (const command of [
    "npx playwright install --with-deps chromium",
    "node scripts/performance/cloudflare-browser.mjs",
    "node scripts/performance/cloudflare-concurrency.mjs",
  ]) {
    const matches = steps.filter((step) => step.includes("run: " + command + "\n"));
    assert.equal(matches.length, 1, command);
    assert.match(matches[0], /steps\.geo\.outputs\.admitted == 'true'/);
    assert.match(matches[0], /steps\.cold\.outputs\.ready == 'true'/);
    assert.match(matches[0], /!cancelled\(\)/);
    if (command.endsWith("cloudflare-browser.mjs")) {
      assert.match(matches[0], /steps\.chromium\.outcome == 'success'/);
    }
  }
  assert.doesNotMatch(stage, /cloudflare-eight-burst-stability\.mjs/);
});

test("protected owner identity is checked before build, after deploy and after probes", () => {
  const source = readFileSync(".github/workflows/cloudflare-native-ssr-staging.yml", "utf8");
  const stage = source.slice(source.indexOf("  deploy-staging:"));
  const before = stage.indexOf(
    "--owner-first-paint --require-distinct-inventory --require-reviewed-owner",
  );
  const build = stage.indexOf("run: npm run build");
  const command = "--ssr --require-distinct-inventory --require-reviewed-owner";
  const after = stage.indexOf(command);
  const postflight = stage.lastIndexOf(command);
  const deploy = stage.indexOf("run: node scripts/performance/deploy-cloudflare-staging.mjs");
  const probes = stage.indexOf("run: node scripts/performance/cloudflare-concurrency.mjs");
  const complete = stage.indexOf(
    "run: node scripts/performance/native-ssr-runner-admission.mjs complete",
  );
  assert.ok(before >= 0 && before < build && build < deploy && deploy < after);
  assert.ok(after < probes && probes < postflight && postflight < complete);
  const verify = source.slice(source.indexOf("  verify:"), source.indexOf("  admit-campaign:"));
  const proofBefore = verify.indexOf("node scripts/release/owner-first-paint-artifacts.mjs retain");
  const proofBuild = verify.indexOf("run: npm run build");
  const proofAfter = verify.indexOf("node scripts/release/owner-first-paint-artifacts.mjs compare");
  assert.ok(proofBefore >= 0 && proofBefore < proofBuild && proofBuild < proofAfter);
});
