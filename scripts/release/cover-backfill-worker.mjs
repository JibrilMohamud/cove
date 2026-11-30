// Private batch ingress. Only the exact approved main-branch GitHub workflow
// SHA may read manifest-listed public-domain EPUBs or write their derivatives.
const root = "derived/epub-covers/";
const issuer = "https://token.actions.githubusercontent.com";
const audience = "cove-epub-cover-backfill";
let keys;
let expires = 0;
const manifests = new Map();
const decode = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
  c.charCodeAt(0),
);
const json = (s) => JSON.parse(new TextDecoder().decode(decode(s)));
const digest = async (b) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const reply = (status) => new Response(null, { status });
async function authorized(request, env) {
  const token = request.headers.get("authorization") || "";
  if (!token.startsWith("Bearer ") || token.length > 12000) return false;
  const parts = token.slice(7).split(".");
  if (parts.length !== 3) return false;
  const h = json(parts[0]);
  const p = json(parts[1]);
  const now = Math.floor(Date.now() / 1000);
  if (
    h.alg !== "RS256" ||
    p.iss !== issuer ||
    p.aud !== audience ||
    p.repository_id !== "1394654429" ||
    p.repository !== "JibrilMohamud/cove" ||
    p.ref !== "refs/heads/main" ||
    p.workflow_ref !==
      "JibrilMohamud/cove/.github/workflows/cove-epub-cover-backfill.yml@refs/heads/main" ||
    p.event_name !== "push" ||
    p.sha !== env.APPROVED_SHA ||
    !Number.isFinite(p.exp) ||
    !Number.isFinite(p.nbf) ||
    p.exp <= now ||
    p.nbf > now + 15
  )
    return false;
  if (!keys || expires < now || !keys.some((k) => k.kid === h.kid)) {
    const r = await fetch(issuer + "/.well-known/jwks");
    if (!r.ok) return false;
    keys = (await r.json()).keys;
    expires = now + 600;
  }
  const jwk = keys.find((k) => k.kid === h.kid && k.kty === "RSA");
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
async function manifest(env, shard) {
  if (!manifests.has(shard)) {
    const object = await env.BUCKET.get(root + "manifests/pg-us-20261130/" + shard + ".json");
    if (!object || object.size > 2 * 1024 * 1024) return null;
    const rows = await object.json();
    manifests.set(shard, new Map(rows.map((row) => [row.id, row])));
  }
  return manifests.get(shard);
}
export default {
  async fetch(request, env) {
    try {
      if (!(await authorized(request, env))) return reply(403);
      const match = new URL(request.url).pathname.match(
        /^\/(manifest|source|thumb)\/([0-9]{1,2})(?:\/([1-9][0-9]{0,8}))?$/,
      );
      if (!match || Number(match[2]) > 19) return reply(404);
      const [, action, shard, id] = match;
      const rows = await manifest(env, shard);
      if (!rows) return reply(503);
      if (action === "manifest" && !id && request.method === "GET")
        return Response.json(Array.from(rows.values()));
      const row = rows.get(id);
      if (
        !row ||
        row.territory !== "US" ||
        !/^[a-f0-9]{64}$/.test(row.sha256) ||
        row.object_key !== "epubs/" + id + ".epub" ||
        !row.approval.startsWith("https://www.gutenberg.org/policy/collection_development.html; ")
      )
        return reply(404);
      if (action === "source" && request.method === "GET") {
        const source = await env.BUCKET.get(row.object_key);
        if (!source || source.size > 25 * 1024 * 1024) return reply(404);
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
      const magic = new TextDecoder().decode(bytes.slice(0, 12));
      const method = request.headers.get("x-cover-method");
      if (
        bytes.byteLength !== length ||
        !magic.startsWith("RIFF") ||
        magic.slice(8) !== "WEBP" ||
        !["declared-cover", "first-page-image", "first-page-text"].includes(method)
      )
        return reply(400);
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
    } catch {
      return reply(503);
    }
  },
};
