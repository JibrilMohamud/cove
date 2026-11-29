// The browser is authorized by Cloudflare Access. A separate short-lived
// request signature authenticates the cross-account QA transport.
const encoder = new TextEncoder();
export const bridgeHeader = "x-cove-preview-bridge";
export const bridgeSecretName = "COVE_QA_PREVIEW_BRIDGE_SECRET";
const maxBodyBytes = 1024 * 1024;
function hex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function key(secret) {
  if (!/^[a-f0-9]{64}$/.test(secret || "")) throw Error("Preview bridge unavailable");
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
async function message(request, timestamp) {
  const url = new URL(request.url);
  const body = ["GET", "HEAD"].includes(request.method)
    ? new Uint8Array()
    : new Uint8Array(await request.clone().arrayBuffer());
  if (body.byteLength > maxBodyBytes) throw Error("Preview request too large");
  const digest = hex(await crypto.subtle.digest("SHA-256", body));
  return encoder.encode(
    JSON.stringify([
      "cove-preview-v1",
      timestamp,
      request.method,
      url.pathname,
      url.search,
      digest,
    ]),
  );
}
export async function signBridgeRequest(request, secret) {
  const timestamp = String(Date.now());
  const signature = await crypto.subtle.sign(
    "HMAC",
    await key(secret),
    await message(request, timestamp),
  );
  return timestamp + "." + hex(signature);
}
export async function verifyBridgeRequest(request, secret) {
  try {
    const value = request.headers.get(bridgeHeader) || "";
    const match = /^(\d{13})\.([a-f0-9]{64})$/.exec(value);
    if (!match || Math.abs(Date.now() - Number(match[1])) > 30_000) return false;
    const signature = Uint8Array.from(match[2].match(/../g), (byte) => parseInt(byte, 16));
    return await crypto.subtle.verify(
      "HMAC",
      await key(secret),
      signature,
      await message(request, match[1]),
    );
  } catch {
    return false;
  }
}
