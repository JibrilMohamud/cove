import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const dir = mkdtempSync(join(tmpdir(), "cove-auth-gate-"));
const originalFetch = globalThis.fetch;
const db = new DatabaseSync(":memory:");
const origin = "https://auth-critical-path.invalid";
const subject = randomUUID();
const sessionId = randomUUID();
const email = "fixture@example.invalid";
const appId = "sb:" + subject;
const fp = createHash("sha256").update(sessionId).digest("hex");
const stamp = () => new Date().toISOString();
const age = (ms) => new Date(Date.now() - ms).toISOString();
const seconds = () => Math.floor(Date.now() / 1000);
const user = {
  id: subject,
  aud: "authenticated",
  role: "authenticated",
  email,
  email_confirmed_at: stamp(),
  app_metadata: { provider: "email" },
  user_metadata: {},
  identities: [],
  created_at: stamp(),
  updated_at: stamp(),
};
const keys = [];
const valid = new Set();
let userCalls = 0;
let jwksCalls = 0;
let logoutCalls = 0;
let refreshCalls = 0;
let failProvider = false;
let failRead = false;
let reads = 0;
let writes = 0;
let refreshToken;

async function signingKey() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const jwk = {
    ...(await crypto.subtle.exportKey("jwk", pair.publicKey)),
    kid: randomUUID(),
    alg: "ES256",
    use: "sig",
  };
  keys.push(jwk);
  return { pair, jwk };
}
const key1 = await signingKey();
async function token(key = key1, patch = {}, accept = true) {
  const body = {
    iss: origin + "/auth/v1",
    aud: "authenticated",
    role: "authenticated",
    sub: subject,
    session_id: sessionId,
    email,
    aal: "aal1",
    is_anonymous: false,
    iat: seconds() - 10,
    exp: seconds() + 3600,
    app_metadata: { provider: "email" },
    user_metadata: { full_name: "Fixture" },
    ...patch,
  };
  const prefix = [
    { alg: "ES256", typ: "JWT", kid: key.jwk.kid },
    body,
  ]
    .map((value) => Buffer.from(JSON.stringify(value)).toString("base64url"))
    .join(".");
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key.pair.privateKey,
    new TextEncoder().encode(prefix),
  );
  const value = prefix + "." + Buffer.from(signature).toString("base64url");
  if (accept) valid.add(value);
  return value;
}
const session = (access_token, expires_at = seconds() + 3600) => ({
  access_token,
  refresh_token: "fixture-refresh",
  expires_at,
  expires_in: 3600,
  token_type: "bearer",
  user,
});
const cookie = (access, expiry) =>
  "fore-auth=base64-" + Buffer.from(JSON.stringify(session(access, expiry))).toString("base64url");

globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  assert.equal(url.origin, origin);
  if (url.pathname.endsWith("/.well-known/jwks.json")) {
    jwksCalls++;
    return Response.json({ keys });
  }
  if (url.pathname === "/auth/v1/user") {
    userCalls++;
    if (failProvider) return Response.json({ message: "fixture unavailable" }, { status: 503 });
    const access = request.headers.get("authorization")?.replace(/^Bearer /i, "");
    return valid.has(access)
      ? Response.json(user)
      : Response.json({ message: "Invalid fixture token" }, { status: 401 });
  }
  if (url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
    refreshCalls++;
    return Response.json(session(refreshToken));
  }
  if (url.pathname === "/auth/v1/logout") {
    logoutCalls++;
    return new Response(null, { status: 204 });
  }
  throw Error("Unexpected provider operation " + url.pathname);
};

function prepare(sql, args = []) {
  const statement = db.prepare(sql);
  return {
    bind: (...values) => prepare(sql, values),
    async first() {
      reads++;
      if (failRead) throw Error("fixture DB unavailable");
      return statement.get(...args) || null;
    },
    async all() {
      reads++;
      return { results: statement.all(...args) };
    },
    async run() {
      writes++;
      statement.run(...args);
      return { success: true };
    },
  };
}
const env = {
  FORE_AUTH_MODE: "supabase",
  SUPABASE_URL: origin,
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_fixture",
  DB: { prepare },
};

try {
  db.exec(`
    CREATE TABLE auth_accounts(provider_id TEXT PRIMARY KEY,app_id TEXT UNIQUE,email TEXT,username TEXT,created_at TEXT,disabled_at TEXT);
    CREATE TABLE profiles(user_id TEXT PRIMARY KEY,name TEXT,created_at TEXT);
    CREATE TABLE pending_account_legal_consents(provider_id TEXT,email TEXT,terms_version TEXT,privacy_version TEXT,accepted_at TEXT,expires_at TEXT,PRIMARY KEY(provider_id,email));
    CREATE TABLE account_legal_consents(user_id TEXT,terms_version TEXT,privacy_version TEXT,accepted_at TEXT,source TEXT,PRIMARY KEY(user_id,terms_version,privacy_version));
    CREATE TABLE account_sessions(id TEXT PRIMARY KEY,user_id TEXT,provider_session_id_hash TEXT,user_agent_summary TEXT,ip_country TEXT,created_at TEXT,last_seen_at TEXT,revoked_at TEXT,revoked_reason TEXT,UNIQUE(user_id,provider_session_id_hash));
  `);
  db.exec(readFileSync("drizzle/0092_auth_provider_verification_receipt.sql", "utf8"));
  db.prepare("INSERT INTO auth_accounts VALUES(?,?,?,?,?,NULL)").run(
    subject,
    appId,
    email,
    "fixture_reader",
    stamp(),
  );
  db.prepare("INSERT INTO profiles VALUES(?,?,?)").run(appId, "Fixture", stamp());
  db.prepare("INSERT INTO account_sessions VALUES(?,?,?,?,?,?,?,NULL,NULL,?)").run(
    "session",
    appId,
    fp,
    "",
    "US",
    stamp(),
    stamp(),
    stamp(),
  );
  await build({
    entryPoints: ["src/features/fore/auth.server.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(dir, "auth.mjs"),
    logLevel: "silent",
  });
  const { createAuth, resolvedIdentity } = await import(pathToFileURL(join(dir, "auth.mjs")).href);
  const access = await token();
  const read = async (value = access, path = "/account", method = "GET", expiry) => {
    const request = new Request("https://fore.test/api/fore" + path, {
      method,
      headers: { cookie: cookie(value, expiry) },
    });
    const auth = await createAuth(request, env);
    await auth.identify();
    return resolvedIdentity(request);
  };
  const snapshot = () => ({ reads, writes, userCalls, jwksCalls, refreshCalls });
  const setReceipt = (value) =>
    db.prepare("UPDATE account_sessions SET provider_verified_at=? WHERE id='session'").run(value);
  const revoke = (value) =>
    db.prepare("UPDATE account_sessions SET revoked_at=? WHERE id='session'").run(value);
  const first = await read();
  assert.equal(first.id, appId);
  assert.equal(first.sessionFingerprint, fp);
  assert.equal(userCalls, 0, "cold asymmetric verification does not call getUser");
  assert.equal(reads, 1);
  assert.equal(writes, 0);
  const warm = snapshot();
  for (let n = 0; n < 12; n++) assert.equal((await read()).id, appId);
  assert.deepEqual(snapshot(), { ...warm, reads: warm.reads + 12 });
  console.log("PASS: warm ordinary identity = one primary read, zero provider calls, zero writes");

  const key2 = await signingKey();
  const rotated = await token(key2);
  assert.equal((await read(rotated)).id, appId, "unknown kid must fetch fresh JWKS");
  assert.ok(jwksCalls > warm.jwksCalls);
  assert.equal(userCalls, 0);
  const elevated = await token(key2, { aal: "aal2" });
  assert.equal((await read(elevated)).aal, "aal2");
  const parts = access.split(".");
  const tampered = parts[0] + "." + parts[1] + "." + "A".repeat(parts[2].length);
  assert.equal(await read(tampered), null);
  for (const patch of [
    { iss: "https://other.invalid/auth/v1" },
    { aud: "anon" },
    { role: "service_role" },
    { is_anonymous: true },
    { sub: randomUUID() },
    { session_id: randomUUID() },
    { nbf: seconds() + 300 },
    { aal: "aal3" },
    { exp: seconds() - 5 },
  ]) {
    const invalid = await token(key2, patch, false);
    assert.equal(await read(invalid), null, "invalid identity claim must not authenticate");
  }

  const beforeRevocation = snapshot();
  revoke(stamp());
  assert.equal(await read(), null);
  assert.deepEqual(snapshot(), { ...beforeRevocation, reads: beforeRevocation.reads + 1 });
  revoke(null);
  db.prepare("UPDATE auth_accounts SET disabled_at=? WHERE provider_id=?").run(stamp(), subject);
  await assert.rejects(read(), /being erased/);
  db.prepare("UPDATE auth_accounts SET disabled_at=NULL WHERE provider_id=?").run(subject);
  failRead = true;
  await assert.rejects(read(), /DB unavailable/);
  failRead = false;

  setReceipt(age(6 * 60_000));
  const beforeStale = snapshot();
  assert.equal((await read()).id, appId);
  assert.equal(userCalls, beforeStale.userCalls + 1);
  assert.equal(writes, beforeStale.writes + 1, "only refresh the provider receipt");
  const refreshed = snapshot();
  assert.equal((await read()).id, appId);
  assert.deepEqual(snapshot(), { ...refreshed, reads: refreshed.reads + 1 });
  setReceipt(age(6 * 60_000));
  failProvider = true;
  await assert.rejects(read(), /temporarily unavailable/);
  failProvider = false;
  setReceipt(stamp());

  // An existing session with no receipt or pending signup consent must
  // enter the provider lifecycle once, not assume local verification.
  setReceipt(null);
  const beforeMigration = snapshot();
  assert.equal((await read()).id, appId);
  assert.ok(userCalls > beforeMigration.userCalls);
  const enrolled = snapshot();
  assert.equal((await read()).id, appId);
  assert.deepEqual(snapshot(), { ...enrolled, reads: enrolled.reads + 1 });
  db.prepare("INSERT INTO pending_account_legal_consents VALUES(?,?,?,?,?,?)").run(
    subject,
    email,
    "2026-10-11",
    "2026-10-11",
    stamp(),
    new Date(Date.now() + 3600_000).toISOString(),
  );
  const beforeConsent = snapshot();
  assert.equal((await read()).id, appId);
  assert.ok(userCalls > beforeConsent.userCalls);
  assert.equal(db.prepare("SELECT count(*) n FROM pending_account_legal_consents").get().n, 0);
  assert.equal(db.prepare("SELECT count(*) n FROM account_legal_consents").get().n, 1);

  const prior = snapshot();
  assert.equal((await read(access, "/account/management")).id, appId);
  assert.ok(userCalls > prior.userCalls, "sensitive read still contacts provider");
  assert.equal(writes, prior.writes, "no routine sensitive-read provisioning writes");
  const mutation = snapshot();
  assert.equal((await read(access, "/library", "POST")).id, appId);
  assert.ok(userCalls > mutation.userCalls, "mutation still contacts provider");

  refreshToken = await token(key2);
  const refreshBefore = snapshot();
  assert.equal((await read(access, "/account", "GET", seconds() - 5)).id, appId);
  assert.equal(refreshCalls, refreshBefore.refreshCalls + 1);

  const request = new Request("https://fore.test/api/fore/auth/logout", {
    method: "POST",
    headers: { cookie: cookie(access) },
  });
  const auth = await createAuth(request, env);
  assert.equal((await auth.handle("/auth/logout")).status, 200);
  assert.equal(logoutCalls, 1);
  assert.equal(await read(), null, "a replayed unexpired token cannot bypass Cove logout");
  console.log("PASS: rotation, refresh, malformed claims, disabled accounts, DB/provider failure, sensitive routes and logout replay");
} finally {
  globalThis.fetch = originalFetch;
  db.close();
  rmSync(dir, { recursive: true, force: true });
}
