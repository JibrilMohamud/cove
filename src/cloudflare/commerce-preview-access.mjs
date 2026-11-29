// Cloudflare Access assertion verification, independent of the proxy edge.
const issuer = "https://wispy-pond-d440.cloudflareaccess.com";
const audience = "d1812529c7e21b2793fd18e304d395fb15e4e9768241dceec5b30b0930b75a2a";
export const previewHost = "checkout-qa.covereads.com";
export const upstreamHost = "cove-commerce-customer-qa-stage.cove-qa-reads.workers.dev";
let keyCache;
function decode(input) {
  if (!/^[A-Za-z0-9_-]+$/.test(input)) throw Error("invalid encoding");
  return Uint8Array.from(
    atob(
      input
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(input.length / 4) * 4, "="),
    ),
    (c) => c.charCodeAt(0),
  );
}
function json(input) {
  return JSON.parse(new TextDecoder().decode(decode(input)));
}
async function keys(refresh = false) {
  if (!refresh && keyCache && keyCache.until > Date.now()) return keyCache.keys;
  const response = await fetch(issuer + "/cdn-cgi/access/certs", {
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error("Access keys unavailable");
  const body = await response.json();
  if (!Array.isArray(body.keys)) throw Error("Access keys invalid");
  keyCache = { keys: body.keys, until: Date.now() + 60_000 };
  return keyCache.keys;
}
export const forwardedAssertion = "x-cove-preview-assertion";
export function previewTokens(request, forwarded = false) {
  if (forwarded)
    return [
      request.headers.get(forwardedAssertion),
      request.headers.get("cf-access-jwt-assertion"),
    ].filter(Boolean);
  const cookie = (request.headers.get("cookie") || "")
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith("CF_Authorization="));
  return [
    request.headers.get("cf-access-jwt-assertion"),
    cookie?.slice("CF_Authorization=".length),
  ].filter(Boolean);
}
async function verifyToken(token) {
  try {
    if (token.length > 16384) return false;
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [h, p, s] = parts;
    const header = json(h),
      claims = json(p),
      now = Math.floor(Date.now() / 1000);
    if (
      header.alg !== "RS256" ||
      typeof header.kid !== "string" ||
      claims.iss !== issuer ||
      claims.type !== "app" ||
      !(Array.isArray(claims.aud) ? claims.aud.includes(audience) : claims.aud === audience) ||
      !Number.isFinite(claims.exp) ||
      claims.exp <= now ||
      !Number.isFinite(claims.iat) ||
      claims.iat > now + 30 ||
      (claims.nbf != null && (!Number.isFinite(claims.nbf) || claims.nbf > now)) ||
      typeof claims.email !== "string" ||
      !claims.email
    )
      return false;
    let jwk = (await keys()).find((k) => k.kid === header.kid && k.kty === "RSA");
    if (!jwk) jwk = (await keys(true)).find((k) => k.kid === header.kid && k.kty === "RSA");
    if (!jwk) return false;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    return await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decode(s),
      new TextEncoder().encode(h + "." + p),
    );
  } catch {
    return false;
  }
}
export async function verifiedPreviewToken(request, forwarded = false) {
  for (const token of new Set(previewTokens(request, forwarded))) {
    if (await verifyToken(token)) return token;
  }
  return null;
}
export async function authorizedPreview(request) {
  return Boolean(await verifiedPreviewToken(request));
}
export function previewResponse(message, status) {
  return new Response(message, {
    status,
    headers: {
      "cache-control": "no-store, max-age=0",
      "x-robots-tag": "noindex, nofollow, noarchive",
      "content-type": "text/plain; charset=utf-8",
    },
  });
}
