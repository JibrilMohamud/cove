import { test } from "node:test";
import assert from "node:assert/strict";
import { waitForBindingPropagation, reportBindingFailure } from "./qa-binding-preflight.mjs";
test("only wait for the remaining propagation interval, independently of request results", async () => {
  const waits = [];
  for (const age of [0, 35000, 60000, 99000])
    await waitForBindingPropagation(10, 10 + age, (ms) => waits.push(ms));
  assert.deepEqual(waits, [60000, 25000]);
  await assert.rejects(waitForBindingPropagation(30, 0));
});
test("500 evidence is bounded and excludes headers, raw data and malformed identifiers", () => {
  const logs = [];
  const receipt = {
    ray: "abcdef1234567890-IAD",
    body: "sensitive",
    ownerRouteMs: 0,
    ingressColo: "IAD",
  };
  reportBindingFailure("paid", receipt, (s) => logs.push(s));
  for (let i = 0; i < 32; i++)
    reportBindingFailure("biosync", { ...receipt, ray: "sensitive" }, (s) => logs.push(s));
  assert.equal(logs.length, 4);
  assert.match(logs[0], /abcdef1234567890-IAD/);
  assert.match(logs[0], /"ownerMarker":true/);
  assert.doesNotMatch(logs.join(""), /sensitive/);
});
