import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { localBindings } from "./local-api.mjs";

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "fore-auth-"));
fs.cpSync("drizzle", path.join(folder, "drizzle"), { recursive: true });
await build({
  entryPoints: ["src/features/fore/api.server.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: path.join(folder, "api.mjs"),
  logLevel: "silent",
});
const { handleCoveApi } = await import(path.join(folder, "api.mjs"));
const originalFetch = globalThis.fetch;
async function request(env, path, body) {
  const response = await handleCoveApi(
    new Request("https://fore.test/api/fore" + path, {
      method: body ? "POST" : "GET",
      headers: {
        origin: "https://fore.test",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    }),
    env,
  );
  return { status: response.status, data: await response.json() };
}
try {
  const env = localBindings(folder);
  Object.assign(env, {
    FORE_AUTH_MODE: "supabase",
    SUPABASE_URL: "https://confirmed.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  });
  assert.deepEqual((await request(env, "/auth/options")).data, { available: true, google: false });
  assert.equal(
    (
      await request(env, "/auth/signup", {
        username: "reader_one",
        email: "not-an-email",
        password: "a-good-password-123",
        acceptTerms: true,
      })
    ).status,
    400,
  );
  let signupCalls = 0;
  globalThis.fetch = async (input) => {
    const url = String(input);
    const pathname = new URL(url).pathname;
    if (pathname === "/auth/v1/settings") return Response.json({ mailer_autoconfirm: false });
    if (pathname === "/auth/v1/signup") {
      signupCalls++;
      const stamp = new Date().toISOString();
      return Response.json({
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          aud: "authenticated",
          role: "authenticated",
          email: "reader@example.com",
          phone: "",
          confirmation_sent_at: stamp,
          app_metadata: { provider: "email", providers: ["email"] },
          user_metadata: { username: "reader_one" },
          identities: [],
          created_at: stamp,
          updated_at: stamp,
        },
        session: null,
      });
    }
    throw Error("Unexpected provider request " + url);
  };
  const created = await request(env, "/auth/signup", {
    username: "reader_one",
    email: "reader@example.com",
    password: "a-good-password-123",
    acceptTerms: true,
  });
  assert.equal(created.status, 200, JSON.stringify(created));
  assert.equal(created.data.verificationRequired, true);
  assert.equal(signupCalls, 1);
  const pending = await env.DB.prepare(
    "SELECT email,terms_version,privacy_version,accepted_at FROM pending_account_legal_consents WHERE provider_id=?",
  )
    .bind("00000000-0000-4000-8000-000000000001")
    .first();
  assert.equal(pending?.email, "reader@example.com");
  assert.equal(pending?.terms_version, "2026-10-11");
  assert.equal(pending?.privacy_version, "2026-10-11");
  assert.ok(pending?.accepted_at, "Consent evidence must be recorded in server-owned D1");

  const missingConsent = await request(env, "/auth/signup", {
    username: "reader_two",
    email: "two@example.com",
    password: "a-good-password-123",
  });
  assert.equal(missingConsent.status, 400);
  assert.equal(signupCalls, 1, "A signup without consent must not reach the provider");
  const forged = await handleCoveApi(
    new Request("https://fore.test/api/fore/account", {
      headers: {
        "oai-authenticated-user-id": "forged-user",
        "oai-authenticated-user-email": "forged@example.com",
      },
    }),
    env,
  );
  assert.equal(forged.status, 200);
  assert.equal(
    (await forged.json()).user,
    null,
    "The verified provider must ignore spoofed legacy identities",
  );
  for (const status of [526, 503, 429, 400]) {
    let loginAttempts = 0;
    globalThis.fetch = async (input) => {
      assert.equal(new URL(String(input)).pathname, "/auth/v1/token");
      loginAttempts++;
      return status === 526
        ? new Response("Invalid SSL certificate", { status })
        : Response.json(
            { error_code: "invalid_credentials", message: "Provider detail must stay private" },
            { status },
          );
    };
    const login = await request(env, "/auth/login", {
      login: "reader@example.com",
      password: "fixture-password",
    });
    assert.equal(
      login.status,
      status === 400 ? 401 : 503,
      "Provider failures must be distinct from rejected credentials",
    );
    assert.equal(loginAttempts, 1, "Never automatically replay a password submission");
    assert.ok(!JSON.stringify(login.data).includes("Provider detail"));
  }
  // A provider certificate failure must never look like a rejected
  // verification code, invalid registration or successful recovery email.
  const originalWarn = console.warn;
  const transportEvents = [];
  console.warn = (event, ...rest) => {
    if (event?.event === "cove_auth_provider_transport_failure") transportEvents.push(event);
    else originalWarn(event, ...rest);
  };
  try {
    for (const [route, body, expectedOperation] of [
      [
        "/auth/signup",
        {
          username: "reader_three",
          email: "three@example.com",
          password: "strong-qa-password",
          acceptTerms: true,
        },
        "signup",
      ],
      ["/auth/verify", { email: "reader@example.com", code: "123456" }, "verify"],
      ["/auth/reset", { email: "reader@example.com" }, "recover"],
      ["/auth/resend", { email: "reader@example.com" }, "resend"],
    ]) {
      let calls = 0;
      globalThis.fetch = async (input) => {
        const target = new URL(String(input));
        if (target.pathname === "/auth/v1/settings")
          return Response.json({ mailer_autoconfirm: false });
        calls++;
        return new Response("private provider body", {
          status: 526,
          headers: { "cf-ray": "a6926c45ed2eda38-DFW" },
        });
      };
      const result = await request(env, route, body);
      assert.equal(result.status, 503, route + " must distinguish provider outage");
      assert.equal(calls, 1, route + " must not replay the mutation");
      assert.ok(!JSON.stringify(result.data).includes("private provider body"));
      const event = transportEvents.at(-1);
      assert.equal(event.operation, expectedOperation);
      assert.equal(event.status, 526);
      assert.equal(event.upstreamRay, "a6926c45ed2eda38-DFW");
      assert.ok(!JSON.stringify(event).includes("reader@example.com"));
      assert.ok(!JSON.stringify(event).includes("strong-qa-password"));
      assert.ok(!JSON.stringify(event).includes("private provider body"));
    }
  } finally {
    console.warn = originalWarn;
  }
  const unsafe = localBindings(folder);
  Object.assign(unsafe, {
    FORE_AUTH_MODE: "supabase",
    SUPABASE_URL: "https://autoconfirm.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  });
  globalThis.fetch = async (input) =>
    new URL(String(input)).pathname === "/auth/v1/settings"
      ? Response.json({ mailer_autoconfirm: true })
      : Response.json({}, { status: 500 });
  const blocked = await request(unsafe, "/auth/signup", {
    username: "reader_two",
    email: "two@example.com",
    password: "another-password-123",
    acceptTerms: true,
  });
  assert.equal(blocked.status, 503);
  assert.match(blocked.data.error, /Email verification must be enabled/);
  console.log(
    "PASS: account availability, email syntax, verified-email requirement, and fail-closed provider configuration.",
  );
} finally {
  globalThis.fetch = originalFetch;
  fs.rmSync(folder, { recursive: true, force: true });
}
