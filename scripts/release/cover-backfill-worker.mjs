// Exact-checkout GitHub OIDC batch ingress. Pilot is restricted to ten approved
// source IDs. Full extraction is denied until all pilot objects are present.
const root = "derived/epub-covers/";
const issuer = "https://token.actions.githubusercontent.com";
const audience = "cove-epub-cover-backfill";
const pilotAudience = audience + "-pilot";
const pilotIds = new Map([
  ["1002", "0"],
  ["10019", "2"],
  ["10020", "2"],
  ["10021", "2"],
  ["10022", "2"],
  ["10023", "2"],
  ["10024", "2"],
  ["10025", "2"],
  ["10026", "2"],
  ["10027", "2"],
]);
let pilotGateUntil = 0;
let keys;
let expires = 0;
const manifests = new Map();
const decode = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(decode(s)));
const digest = async (b) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const reply = (status, stage = "ok") =>
  new Response(null, {
    status,
    headers: { "x-cove-cover-stage": stage, "cache-control": "no-store" },
  });
class StageError extends Error {
  constructor(stage, status = 403) {
    super(stage);
    this.stage = stage;
    this.status = status;
  }
}
function requireClaim(ok, stage) {
  if (!ok) throw new StageError(stage);
}
async function authorized(request, env) {
  const token = request.headers.get("authorization") || "";
  requireClaim(token.startsWith("Bearer ") && token.length <= 12000, "missing_bearer");
  const parts = token.slice(7).split(".");
  requireClaim(parts.length === 3, "invalid_token");
  let h, p;
  try {
    h = json(parts[0]);
    p = json(parts[1]);
  } catch {
    throw new StageError("invalid_token");
  }
  const now = Math.floor(Date.now() / 1000);
  requireClaim(h.alg === "RS256" && typeof h.kid === "string", "algorithm");
  requireClaim(p.iss === issuer, "issuer");
  requireClaim(p.aud === audience || p.aud === pilotAudience, "audience");
  requireClaim(
    String(p.repository_id) === "1394654429" && p.repository === "JibrilMohamud/cove",
    "repository",
  );
  requireClaim(typeof env.APPROVED_REF === "string" && p.ref === env.APPROVED_REF, "ref");
  requireClaim(
    p.workflow_ref ===
      "JibrilMohamud/cove/.github/workflows/cove-epub-cover-backfill.yml@" + env.APPROVED_REF,
    "workflow_ref",
  );
  requireClaim(p.event_name === env.APPROVED_EVENT, "event");
  requireClaim(
    /^[a-f0-9]{40}$/.test(env.APPROVED_SHA || "") && p.sha === env.APPROVED_SHA,
    "checkout",
  );
  requireClaim(
    Number.isFinite(p.exp) && Number.isFinite(p.nbf) && p.exp > now && p.nbf <= now + 15,
    "token_time",
  );
  try {
    if (!keys || expires < now || !keys.some((k) => k.kid === h.kid)) {
      const r = await fetch(issuer + "/.well-known/jwks", {
        signal: AbortSignal.timeout(10000),
        headers: { accept: "application/json" },
      });
      if (!r.ok) throw new StageError("jwks_http", 503);
      const body = await r.json();
      if (!Array.isArray(body.keys)) throw new StageError("jwks_invalid", 503);
      keys = body.keys;
      expires = now + 600;
    }
    const jwk = keys.find((k) => k.kid === h.kid && k.kty === "RSA");
    requireClaim(!!jwk, "signing_key");
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    requireClaim(
      await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        key,
        decode(parts[2]),
        new TextEncoder().encode(parts[0] + "." + parts[1]),
      ),
      "signature",
    );
  } catch (error) {
    if (error instanceof StageError) throw error;
    throw new StageError("jwks_or_crypto", 503);
  }
  return p.aud === pilotAudience ? "pilot" : "full";
}
async function manifest(env, shard) {
  if (!manifests.has(shard)) {
    const object = await env.BUCKET.get(root + "manifests/pg-us-20261130/" + shard + ".json");
    if (!object || object.size > 2 * 1024 * 1024)
      throw new StageError("manifest_missing_or_oversized", 503);
    const rows = await object.json();
    if (!Array.isArray(rows)) throw new StageError("manifest_invalid", 503);
    if (manifests.size >= 4) manifests.delete(manifests.keys().next().value);
    manifests.set(shard, new Map(rows.map((row) => [row.id, row])));
  }
  return manifests.get(shard);
}
function approvedRow(row, id) {
  return (
    row &&
    row.territory === "US" &&
    /^[a-f0-9]{64}$/.test(row.sha256) &&
    row.object_key === "epubs/" + id + ".epub" &&
    typeof row.approval === "string" &&
    row.approval.startsWith("https://www.gutenberg.org/policy/collection_development.html; ")
  );
}
async function pilotComplete(env) {
  if (Date.now() < pilotGateUntil) return true;
  const inventories = new Map();
  for (const shard of new Set(pilotIds.values()))
    inventories.set(shard, await manifest(env, shard));
  const results = await Promise.all(
    Array.from(pilotIds, async ([id, shard]) => {
      const row = inventories.get(shard).get(id);
      if (!approvedRow(row, id)) return false;
      const key = root + id + "/" + row.sha256 + ".webp";
      const [obj, sidecar] = await Promise.all([
        env.BUCKET.head(key),
        env.BUCKET.get(key + ".json"),
      ]);
      if (!obj || !sidecar || sidecar.size > 4096) return false;
      const receipt = await sidecar.json();
      return (
        obj.customMetadata?.["source-sha256"] === row.sha256 &&
        obj.customMetadata?.["cover-sha256"] === receipt["cover-sha256"] &&
        receipt["source-sha256"] === row.sha256 &&
        receipt["approved-public-cover"] === "true" &&
        receipt.territory === "US" &&
        /^[a-f0-9]{64}$/.test(receipt["cover-sha256"] || "")
      );
    }),
  );
  if (!results.every(Boolean)) return false;
  pilotGateUntil = Date.now() + 60_000;
  return true;
}
export default {
  async fetch(request, env) {
    try {
      const mode = await authorized(request, env);
      if (mode === "full" && !(await pilotComplete(env))) return reply(403, "pilot_incomplete");
      const match = new URL(request.url).pathname.match(
        /^\/(manifest|source|thumb)\/([0-9]{1,2})(?:\/([1-9][0-9]{0,8}))?$/,
      );
      if (!match || Number(match[2]) > 19) return reply(404);
      const [, action, shard, id] = match;
      const rows = await manifest(env, shard);
      if (action === "manifest" && !id && request.method === "GET") {
        const approved = Array.from(rows.values()).filter(
          (row) => approvedRow(row, row.id) && (mode === "full" || pilotIds.get(row.id) === shard),
        );
        return Response.json(approved, { headers: { "cache-control": "no-store" } });
      }
      if (mode === "pilot" && pilotIds.get(id) !== shard) return reply(403, "pilot_scope");
      const row = rows.get(id);
      if (!approvedRow(row, id)) return reply(404, "source_not_approved");
      if (action === "source" && request.method === "GET") {
        const source = await env.BUCKET.get(row.object_key);
        if (!source) return reply(404, "source_missing");
        if (source.size > 32 * 1024 * 1024) return reply(413, "source_too_large");
        return new Response(source.body, {
          headers: { "content-type": "application/epub+zip", "cache-control": "no-store" },
        });
      }
      if (action !== "thumb") return reply(404);
      const key = root + id + "/" + row.sha256 + ".webp";
      if (request.method === "HEAD") {
        const existing = await env.BUCKET.head(key);
        const metadata = existing?.customMetadata;
        if (metadata?.["source-sha256"] === row.sha256 && metadata?.territory === "US")
          return reply(200);
        const sidecar = await env.BUCKET.get(key + ".json");
        if (existing && sidecar && sidecar.size <= 4096) {
          const receipt = await sidecar.json();
          if (receipt["source-sha256"] === row.sha256 && receipt.territory === "US")
            return reply(200);
        }
        return reply(404);
      }
      if (request.method !== "PUT") return reply(405);
      const length = Number(request.headers.get("content-length"));
      if (!Number.isInteger(length) || length < 12 || length > 512 * 1024) return reply(413);
      const bytes = await request.arrayBuffer();
      // RIFF contains a binary little-endian length at offsets 4–7. Never
      // decode that field as UTF-8 before checking the fixed FourCC offsets.
      const decoder = new TextDecoder();
      const riff = decoder.decode(bytes.slice(0, 4));
      const webp = decoder.decode(bytes.slice(8, 12));
      const method = request.headers.get("x-cover-method");
      if (
        bytes.byteLength !== length ||
        riff !== "RIFF" ||
        webp !== "WEBP" ||
        !["declared-cover", "first-page-image", "first-page-text"].includes(method)
      )
        return reply(400, "invalid_webp");
      const receipt = {
        "source-sha256": row.sha256,
        "cover-sha256": await digest(bytes),
        "approved-public-cover": "true",
        "approval-reference": row.approval,
        territory: "US",
        method,
      };
      await env.BUCKET.put(key, bytes, {
        httpMetadata: { contentType: "image/webp", cacheControl: "private, no-store" },
        customMetadata: receipt,
      });
      await env.BUCKET.put(key + ".json", JSON.stringify(receipt));
      return Response.json({ sha256: receipt["cover-sha256"] });
    } catch (error) {
      if (error instanceof StageError) return reply(error.status, error.stage);
      return reply(503, "gateway_exception");
    }
  },
};
