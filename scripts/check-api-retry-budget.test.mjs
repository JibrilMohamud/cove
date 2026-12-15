import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
const result = await build({
  entryPoints: ["src/features/fore/api-transport.ts"],
  bundle: true,
  write: false,
  format: "esm",
  platform: "node",
});
const { requestCove } = await import(
  "data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);
test("unreadable 401 and unhinted 429 are never replayed", async () => {
  const original = globalThis.fetch;
  try {
    for (const status of [401, 429]) {
      let calls = 0;
      globalThis.fetch = async () => {
        calls++;
        return new Response("not JSON", { status });
      };
      await assert.rejects(requestCove("/account"), (e) => e.status === status);
      assert.equal(calls, 1);
    }
  } finally {
    globalThis.fetch = original;
  }
});
test("retry cannot exceed original total request budget", async () => {
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ error: "busy" }, { status: 503 });
    };
    await assert.rejects(
      requestCove("/catalog", "GET", undefined, { timeoutMs: 50 }),
      (e) => e.status === 503,
    );
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
test("abort during a provider-directed retry delay prevents second fetch", async () => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return Response.json({ error: "busy" }, { status: 503, headers: { "retry-after": "1" } });
    };
    const pending = requestCove("/account", "GET", undefined, { signal: controller.signal });
    setTimeout(() => controller.abort(), 20);
    await assert.rejects(pending, (e) => e.name === "AbortError");
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});
