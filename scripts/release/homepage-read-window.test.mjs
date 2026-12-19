import { test } from "node:test";
import assert from "node:assert/strict";
import { HomepageReadWindow } from "../../src/storefront-strangler/homepage-read-window.ts";

test("a withdrawal after dispatch cannot join a stale in-flight read", async () => {
  const w = new HomepageReadWindow();
  const model = {};
  const started = Promise.withResolvers();
  const gate = Promise.withResolvers();
  let calls = 0;
  const query = async () => {
    calls++;
    started.resolve();
    return gate.promise;
  };
  const a = w.read(model, query);
  const b = w.read(model, query);
  await started.promise;
  assert.equal(calls, 1);
  assert.equal(await w.read(model, async () => "denied"), "denied");
  gate.resolve("prior");
  assert.deepEqual(await Promise.all([a, b]), ["prior", "prior"]);
  assert.equal(await w.read(model, async () => "current"), "current");
});
test("separate markets and replacement models never share, failed windows expire", async () => {
  const w = new HomepageReadWindow();
  const m = {};
  const p = w.read(m, async () => {
    throw Error("primary unavailable");
  });
  const q = w.read(m, async () => true);
  const r = w.read({}, async () => 42);
  await Promise.all([
    assert.rejects(p, /primary unavailable/),
    assert.rejects(q, /primary unavailable/),
  ]);
  assert.equal(await r, 42);
  assert.equal(await w.read(m, async () => false), false);
});
test("bounded fan-in rejects overflow without adding primary work", async () => {
  const w = new HomepageReadWindow();
  const m = {};
  let calls = 0;
  const read = () => w.read(m, async () => ++calls);
  const accepted = Array.from({ length: 32 }, read);
  await assert.rejects(read(), /window_full/);
  assert.deepEqual(await Promise.all(accepted), Array(32).fill(1));
});

import { safeProbeTelemetry } from "../check-production-storefront-performance.mjs";
test("capacity evidence retains numeric owner D1 time without arbitrary identifiers", () => {
  const input = new Headers({
    "server-timing":
      'cove_backend_owner_d1;dur=981.3, cove_backend_owner_sql;dur=4.2, cove_customer_42;dur=10, cove_backend_owner_d1;desc="private"',
  });
  assert.equal(
    safeProbeTelemetry(input, 1000, 1001).timing,
    "cove_backend_owner_d1;dur=981.3, cove_backend_owner_sql;dur=4.2",
  );
});

test("an idle market reads at once; only reads behind an in-flight read batch", async () => {
  const w = new HomepageReadWindow();
  const m = {};
  const began = performance.now();
  const gate = Promise.withResolvers();
  const first = w.read(m, async () => {
    const at = performance.now() - began;
    await gate.promise;
    return at;
  });
  await new Promise((r) => setTimeout(r, 1));
  const queued = performance.now();
  const second = w.read(m, async () => performance.now() - queued);
  gate.resolve();
  assert.ok((await first) < 15, "idle read is not delayed by the batching window");
  assert.ok((await second) >= 20, "a read behind an in-flight read waits for the batch");
  const idle = performance.now();
  assert.ok((await w.read(m, async () => performance.now() - idle)) < 15, "idle again");
});
