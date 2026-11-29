import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizedPreview,
  audience,
  forwardedAssertion,
  previewHost,
  upstreamHost,
} from "../../src/cloudflare/commerce-preview-access.mjs";
import {
  bridgeHeader,
  signBridgeRequest,
  verifyBridgeRequest,
} from "../../src/cloudflare/commerce-preview-bridge-auth.mjs";
import gateway from "../../src/cloudflare/commerce-preview-gateway.mjs";
import { commerceQaIngress } from "../../src/cloudflare/commerce-qa-ingress.mjs";
test("interactive Access JWT is independently verified; expiry and audience fail closed", async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const publicKey = { ...(await crypto.subtle.exportKey("jwk", pair.publicKey)), kid: "test-key" };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "https://wispy-pond-d440.cloudflareaccess.com",
    aud: ["d1812529c7e21b2793fd18e304d395fb15e4e9768241dceec5b30b0930b75a2a"],
    type: "app",
    email: "preview@example.invalid",
    iat: now,
    exp: now + 120,
  };
  const sign = async (overrides) => {
    const body =
      encode({ alg: "RS256", kid: "test-key" }) + "." + encode({ ...claims, ...overrides });
    return (
      body +
      "." +
      Buffer.from(
        await crypto.subtle.sign(
          "RSASSA-PKCS1-v1_5",
          pair.privateKey,
          new TextEncoder().encode(body),
        ),
      ).toString("base64url")
    );
  };
  const originalFetch = globalThis.fetch;
  let proxied = 0;
  const bridgeSecret = "c".repeat(64);
  const gatewayEnv = { COVE_QA_PREVIEW_BRIDGE_SECRET: bridgeSecret };
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    if (url.hostname === "wispy-pond-d440.cloudflareaccess.com")
      return Response.json({ keys: [publicKey] });
    proxied++;
    assert.equal(url.hostname, upstreamHost);
    assert.ok(await verifyBridgeRequest(input, bridgeSecret));
    assert.equal(input.headers.has(forwardedAssertion), false);
    assert.equal(input.headers.has("cf-access-jwt-assertion"), false);
    return new Response("ok", {
      headers: {
        "x-cove-qa-ingress-instance": "a".repeat(32),
        "set-cookie": "session=x; Secure; Domain=.covereads.com",
      },
    });
  };
  try {
    const request = (token, host = previewHost) =>
      new Request("https://" + host + "/", {
        headers: token ? { "cf-access-jwt-assertion": token } : {},
      });
    const good = await sign({});
    assert.equal(await authorizedPreview(request(good)), true);
    assert.equal(await authorizedPreview(request(await sign({ aud: ["other"] }))), false);
    assert.equal(await authorizedPreview(request(await sign({ exp: now - 1 }))), false);
    assert.equal(
      await authorizedPreview(request(await sign({ iss: "https://wrong.invalid" }))),
      false,
    );
    assert.equal(
      await authorizedPreview(request(good.slice(0, good.lastIndexOf(".") + 1) + "AA")),
      false,
    );
    assert.equal((await gateway.fetch(request(), gatewayEnv)).status, 401);
    assert.equal(proxied, 0);
    const result = await gateway.fetch(request(good), gatewayEnv);
    assert.equal(result.status, 200);
    assert.equal(proxied, 1);
    const cookieRequest = new Request("https://" + previewHost + "/", {
      headers: { cookie: "CF_Authorization=" + good },
    });
    assert.equal(await authorizedPreview(cookieRequest), true);
    assert.equal((await gateway.fetch(cookieRequest, gatewayEnv)).status, 200);
    assert.equal(proxied, 2);
    assert.equal(
      (await gateway.fetch(request(), gatewayEnv, { access: { aud: audience } })).status,
      200,
    );
    assert.equal(proxied, 3);
    assert.equal(
      (await gateway.fetch(request(), gatewayEnv, { access: { aud: "other" } })).status,
      401,
    );
    assert.equal(proxied, 3);
    const minimalToken = await sign({ type: undefined, email: undefined, iat: undefined });
    assert.equal(await authorizedPreview(request(minimalToken)), true);
    assert.doesNotMatch(result.headers.get("set-cookie"), /domain=/i);
    const app = {
      async fetch(req) {
        assert.equal(req.headers.get("authorization"), "Bearer " + "b".repeat(64));
        assert.equal(req.headers.has("cf-access-jwt-assertion"), false);
        assert.equal(req.headers.has(bridgeHeader), false);
        return new Response("ok");
      },
    };
    const ingress = commerceQaIngress(app, "a".repeat(32));
    const env = {
      COVE_SSR_STAGING: "1",
      COVE_SSR_STAGING_COMMERCE_QA: "1",
      STRIPE_LIVEMODE: "false",
      COVE_LEGAL_WRITER_PRIMARY_ID: "f9354381-bd9f-496b-bd05-d6f62a32ec0c",
      COVE_SSR_STAGING_GATE_KEY: "b".repeat(64),
      COVE_QA_PREVIEW_BRIDGE_SECRET: bridgeSecret,
    };
    const forwarded = new Request("https://" + upstreamHost + "/api/fore/checkout/quote", {
      method: "POST",
      body: '{"product":"qa"}',
    });
    forwarded.headers.set(bridgeHeader, await signBridgeRequest(forwarded, bridgeSecret));
    assert.equal((await ingress.fetch(forwarded, env)).status, 401);
    assert.equal(
      (
        await ingress.fetch(forwarded, {
          ...env,
          COVE_QA_INTERACTIVE_PREVIEW_EXPIRES_AT: String(Date.now() + 60000),
        })
      ).status,
      200,
    );
    assert.equal(
      (
        await ingress.fetch(
          new Request(forwarded.url, {
            method: "POST",
            headers: forwarded.headers,
            body: '{"product":"tampered"}',
          }),
          {
            ...env,
            COVE_QA_INTERACTIVE_PREVIEW_EXPIRES_AT: String(Date.now() + 60000),
          },
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await ingress.fetch(forwarded, {
          ...env,
          COVE_QA_INTERACTIVE_PREVIEW_EXPIRES_AT: String(Date.now() - 1),
        })
      ).status,
      401,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
