import assert from "node:assert/strict";
import test from "node:test";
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
