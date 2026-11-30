// Transient deployment credential handoff. This Worker is never a storefront
// or backend authority. The credential is scoped to the unroutable candidate.
const issuer = "https://token.actions.githubusercontent.com";
const decode = (value) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (value) => JSON.parse(new TextDecoder().decode(decode(value)));
const deny = () =>
  new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
async function allowed(request, env) {
  if (
    request.method !== "POST" ||
    new URL(request.url).pathname !== "/deployment-token" ||
    !env.DEPLOY_TOKEN ||
    Date.now() >= Number(env.EXPIRES_MS)
  )
    return false;
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ") || header.length > 16000) return false;
  const parts = header.slice(7).split(".");
  if (parts.length !== 3) return false;
  const h = json(parts[0]);
  const p = json(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (
    h.alg !== "RS256" ||
    p.iss !== issuer ||
    p.aud !== "cove-native-app-deploy" ||
    p.repository_id !== "1394654429" ||
    p.repository_owner_id !== "183439581" ||
    p.repository !== "JibrilMohamud/cove" ||
    p.event_name !== "pull_request" ||
    p.ref !== "refs/pull/984/merge" ||
    p.head_ref !== "fix/cloudflare-full-application-migration" ||
    p.base_ref !== "main" ||
    p.workflow_ref !==
      "JibrilMohamud/cove/.github/workflows/cloudflare-full-app-candidate.yml@refs/pull/984/merge" ||
    p.sha !== env.APPROVED_CHECKOUT ||
    p.run_id !== env.APPROVED_RUN_ID ||
    p.run_attempt !== env.APPROVED_ATTEMPT ||
    !Number.isFinite(p.exp) ||
    !Number.isFinite(p.nbf) ||
    p.exp <= now ||
    p.nbf > now + 15
  )
    return false;
  const response = await fetch(issuer + "/.well-known/jwks");
  if (!response.ok) return false;
  const { keys } = await response.json();
  const jwk = keys.find((key) => key.kid === h.kid && key.kty === "RSA");
  if (!jwk) return false;
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  return crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    decode(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]),
  );
}
export default {
  async fetch(request, env) {
    try {
      if (!(await allowed(request, env))) return deny();
      return Response.json(
        { token: env.DEPLOY_TOKEN },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      return deny();
    }
  },
};
