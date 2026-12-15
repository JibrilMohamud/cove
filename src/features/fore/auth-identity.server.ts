import type { CoveEnv } from "./api.server";

// All current account/session decisions are one indexed primary statement.
// s.* also permits a rolling migration: an old schema has no receipt column
// and therefore cannot activate the local fast path.
export type AuthGate = {
  app_id: string;
  email: string;
  username: string | null;
  disabled_at: string | null;
  profile_id: string | null;
  session_id: string | null;
  revoked_at: string | null;
  pending_consent: number;
  provider_verified_at?: string | null;
};

export async function authGate(
  db: CoveEnv["DB"],
  subject: string,
  fingerprint: string,
  email: string,
) {
  return db
    .prepare(
      "SELECT a.app_id,a.email,a.username,a.disabled_at,p.user_id profile_id,s.id session_id,EXISTS(SELECT 1 FROM pending_account_legal_consents c WHERE c.provider_id=a.provider_id AND c.email=? AND c.expires_at>?) pending_consent,s.* FROM auth_accounts a LEFT JOIN profiles p ON p.user_id=a.app_id LEFT JOIN account_sessions s ON s.user_id=a.app_id AND s.provider_session_id_hash=? WHERE a.provider_id=?",
    )
    .bind(email.toLowerCase(), new Date().toISOString(), fingerprint, subject)
    .first<AuthGate>();
}

export function currentIdentity(gate: AuthGate, email: string) {
  return (
    !gate.disabled_at &&
    !gate.revoked_at &&
    !!gate.profile_id &&
    !!gate.session_id &&
    gate.email === email.toLowerCase() &&
    gate.pending_consent === 0
  );
}

// Explicit read-only routes, not a prefix-wide exemption. Protected files,
// financial data, account management, staff and security operations retain
// provider verification. Mutations always take the provider path.
export function localIdentityRoute(request: Request) {
  if (request.method !== "GET") return false;
  const path = new URL(request.url).pathname;
  return (
    [
      "/api/fore/account",
      "/api/fore/account/collection",
      "/api/fore/catalog",
      "/api/fore/taxonomy",
      "/api/fore/storefront/context",
      "/api/fore/storefront/page",
      "/api/fore/storefront/bootstrap",
      "/api/fore/search/suggest",
      "/api/fore/audiobooks",
      "/api/fore/recommendations/account",
      "/api/fore/recommendations/taste",
    ].includes(path) ||
    /^\/api\/fore\/books\/[A-Za-z0-9_-]{1,160}(?:\/detail)?$/.test(path) ||
    /^\/api\/fore\/products\/[A-Za-z0-9_-]{1,160}\/detail$/.test(path)
  );
}

type ClaimsClient = {
  getSession(): Promise<{ data: { session: { access_token: string } | null }; error: unknown }>;
  getClaims(jwt: string): Promise<{
    data: unknown;
    error: unknown;
  }>;
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// getSession supplies only the opaque token; never trust its user object.
// getClaims is the Supabase SDK's signature verification and JWKS cache.
// Strict claims validation occurs AFTER verification. Unknown/legacy keys,
// expiry, refresh failures and malformed claims use the provider fallback.
export async function verifiedSessionClaims(auth: ClaimsClient, providerUrl: string) {
  try {
    const session = await auth.getSession();
    const token = session.data.session?.access_token;
    if (session.error || !token || token.length > 32768) return null;
    // An unsigned header can only select the verification method. Never
    // let legacy symmetric tokens trigger a second provider call via getClaims.
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const untrusted = JSON.parse(atob(parts[0].replace(/-/g, "+").replace(/_/g, "/")));
    if (!["ES256", "RS256"].includes(untrusted.alg) || typeof untrusted.kid !== "string")
      return null;
    const result = await auth.getClaims(token);
    if (result.error || !result.data) return null;
    const verified = result.data as { header: unknown; claims: unknown };
    const header = verified.header as { alg?: unknown; kid?: unknown };
    const c = verified.claims as {
      iss?: unknown;
      aud?: unknown;
      exp?: unknown;
      iat?: unknown;
      nbf?: unknown;
      sub?: unknown;
      session_id?: unknown;
      role?: unknown;
      email?: unknown;
      aal?: unknown;
      is_anonymous?: unknown;
      app_metadata?: { provider?: unknown };
      user_metadata?: { full_name?: unknown };
    };
    const at = Math.floor(Date.now() / 1000);
    if (
      !["ES256", "RS256"].includes(String(header.alg)) ||
      typeof header.kid !== "string" ||
      !header.kid ||
      c.iss !== providerUrl.replace(/\/$/, "") + "/auth/v1" ||
      c.aud !== "authenticated" ||
      c.role !== "authenticated" ||
      c.is_anonymous !== false ||
      typeof c.exp !== "number" ||
      !Number.isSafeInteger(c.exp) ||
      c.exp <= at ||
      typeof c.iat !== "number" ||
      !Number.isSafeInteger(c.iat) ||
      c.iat > at ||
      c.exp <= c.iat ||
      (c.nbf !== undefined &&
        (typeof c.nbf !== "number" || !Number.isSafeInteger(c.nbf) || c.nbf > at)) ||
      typeof c.sub !== "string" ||
      !uuid.test(c.sub) ||
      typeof c.session_id !== "string" ||
      !uuid.test(c.session_id) ||
      typeof c.email !== "string" ||
      !c.email ||
      (c.aal !== "aal1" && c.aal !== "aal2") ||
      typeof c.app_metadata?.provider !== "string" ||
      !c.app_metadata.provider
    )
      return null;
    const hash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(c.session_id)),
    );
    return {
      sub: c.sub,
      email: c.email,
      aal: c.aal === "aal2" ? ("aal2" as const) : ("aal1" as const),
      provider: c.app_metadata.provider,
      name:
        typeof c.user_metadata?.full_name === "string"
          ? c.user_metadata.full_name.slice(0, 80)
          : "",
      fingerprint: [...hash].map((x) => x.toString(16).padStart(2, "0")).join(""),
    };
  } catch {
    return null;
  }
}
