import assert from "node:assert/strict";
import test from "node:test";
import { probeAuthProviderSettings } from "../../src/features/fore/auth-provider-readiness.ts";

test("provider readiness distinguishes transport, HTTP and schema failures without leaking data", async () => {
  const probe = (transport) =>
    probeAuthProviderSettings("https://fixture.supabase.co", "sb_publishable_fixture", transport);
  let calls = 0;
  const result = await probe(async (url, init) => {
    calls++;
    assert.equal(url, "https://fixture.supabase.co/auth/v1/settings");
    assert.equal(init.redirect, "manual");
    assert.equal(init.headers.apikey, "sb_publishable_fixture");
    return Response.json({ mailer_autoconfirm: false });
  });
  assert.deepEqual(result, { available: true, reason: "ready", providerStatus: 200 });
  assert.equal(calls, 1);
  assert.deepEqual(
    await probe(async () => {
      throw Error("private error");
    }),
    { available: false, reason: "transport_failure", providerStatus: 0 },
  );
  assert.deepEqual(
    await probe(async () => new Response("private provider body", { status: 526 })),
    { available: false, reason: "provider_http_failure", providerStatus: 526 },
  );
  for (const response of [Response.json({}), new Response("private malformed body")]) {
    assert.deepEqual(await probe(async () => response), {
      available: false,
      reason: "provider_contract_invalid",
      providerStatus: 200,
    });
  }
});

test("provider redirect fails closed without forwarding the API key", async () => {
  const requests = [];
  const result = await probeAuthProviderSettings(
    "https://fixture.supabase.co",
    "fixture",
    async (url, init) => {
      requests.push(new Request(url, init));
      return Response.redirect("https://elsewhere.invalid/", 307);
    },
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].redirect, "manual");
  assert.deepEqual(result, {
    available: false,
    reason: "provider_http_failure",
    providerStatus: 307,
  });
});
