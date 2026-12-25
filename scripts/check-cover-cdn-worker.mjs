// Behavioural checks for the cover CDN publisher and revocation watcher, with
// in-memory R2 buckets, a fake rights owner, a fake purge API and real RS256
// GitHub-style OIDC tokens.
import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import worker, {
  CACHE_CONTROL,
  WIDTHS,
  coverKeys,
  coverUrls,
  variantKey,
  variantUrl,
  watch,
} from "./release/cover-cdn-worker.mjs";

const hex = (s) => createHash("sha256").update(s).digest("hex");

class MemoryBucket {
  constructor() {
    this.objects = new Map();
    this.version = 0;
  }
  record(key) {
    const o = this.objects.get(key);
    if (!o) return null;
    return {
      key,
      size: o.body.byteLength,
      etag: o.etag,
      httpMetadata: o.httpMetadata,
      customMetadata: o.customMetadata,
    };
  }
  async head(key) {
    return this.record(key);
  }
  async get(key) {
    const o = this.objects.get(key);
    if (!o) return null;
    const body = o.body;
    return {
      ...this.record(key),
      body: new Blob([body]).stream(),
      json: async () => JSON.parse(new TextDecoder().decode(body)),
      arrayBuffer: async () => body.slice(0),
    };
  }
  async put(key, value, options = {}) {
    const existing = this.objects.get(key);
    if (options.onlyIf?.etagMatches && existing?.etag !== options.onlyIf.etagMatches) return null;
    let body;
    if (typeof value === "string") body = new TextEncoder().encode(value).buffer;
    else if (value instanceof ArrayBuffer) body = value.slice(0);
    else if (ArrayBuffer.isView(value))
      body = value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
    else body = await new Response(value).arrayBuffer();
    this.objects.set(key, {
      body,
      etag: "e" + ++this.version,
      httpMetadata: options.httpMetadata || {},
      customMetadata: options.customMetadata || {},
    });
    return this.record(key);
  }
  async delete(keys) {
    for (const key of [keys].flat()) this.objects.delete(key);
  }
  async list({ prefix = "", cursor, limit = 1000 } = {}) {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = keys.slice(start, start + limit);
    return {
      objects: page.map((k) => this.record(k)),
      truncated: start + limit < keys.length,
      cursor: String(start + limit),
    };
  }
}

// ------------------------------------------------------------------ fakes
const { publicKey, privateKey } = await webcrypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const jwk = { ...(await webcrypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
const b64 = (data) => Buffer.from(data).toString("base64url");
async function token(overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    iss: "https://token.actions.githubusercontent.com",
    aud: "cove-cover-cdn",
    repository: "JibrilMohamud/cove",
    repository_id: "1394654429",
    ref: "refs/heads/main",
    ref_protected: "true",
    workflow_ref: "JibrilMohamud/cove/.github/workflows/cove-cover-cdn.yml@refs/heads/main",
    event_name: "workflow_dispatch",
    actor: "operator",
    run_id: "42",
    nbf: now - 5,
    exp: now + 300,
    ...overrides,
  };
  const head =
    b64(JSON.stringify({ alg: "RS256", kid: "k1" })) + "." + b64(JSON.stringify(payload));
  const signature = await webcrypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(head),
  );
  return head + "." + b64(signature);
}

const owner = { clock: "a".repeat(24), covers: {}, calls: 0, down: false, asked: [] };
const purges = [];
let purgeFails = false;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href === "https://token.actions.githubusercontent.com/.well-known/jwks")
    return Response.json({ keys: [jwk] });
  if (url.pathname === "/api/fore/covers/eligibility") {
    owner.calls++;
    if (owner.down) return new Response("", { status: 400 });
    const ids = (url.searchParams.get("ids") || "").split(",").filter(Boolean);
    owner.asked.push(...ids);
    assert.ok(ids.length <= 300, "eligibility batches stay within the owner's cap");
    const covers = Object.fromEntries(
      ids.filter((id) => owner.covers[id]).map((id) => [id, owner.covers[id]]),
    );
    return Response.json({ clock: owner.clock, covers });
  }
  if (url.pathname.endsWith("/purge_cache")) {
    assert.equal(init.headers.authorization, "Bearer purge-secret");
    if (purgeFails) return Response.json({ success: false }, { status: 500 });
    const { files } = JSON.parse(init.body);
    assert.ok(files.length <= 100, "purge requests stay within 100 URLs");
    purges.push(...files);
    return Response.json({ success: true });
  }
  throw new Error("unexpected fetch " + url.href);
};
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn) => realTimeout(fn, 0); // no real back-off waits in tests

// ------------------------------------------------------------------ fixtures
const PRIVATE = new MemoryBucket();
const PUBLIC = new MemoryBucket();
const env = {
  PRIVATE,
  PUBLIC,
  COVE_ORIGIN: "https://www.covereads.com",
  ZONE_ID: "07e218b2e74bc522122e0994b8e37576",
  PURGE_TOKEN: "purge-secret",
};
const webp = (label) => {
  const body = new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 " + label);
  return body.buffer.slice(0);
};
// An ISO-BMFF ftyp box (size 28) with the AVIF brand, then a payload.
const avif = (label, brand = "avif") => {
  const head = Buffer.alloc(28);
  head.writeUInt32BE(28, 0);
  head.write("ftyp", 4);
  head.write(brand, 8);
  head.write("\0\0\0\0", 12);
  head.write(brand + "mif1miaf", 16);
  return Buffer.concat([head, Buffer.from(label)]);
};
async function addPrivateCover(id, approved = true, sidecarOnly = false) {
  const assetHash = hex("epub" + id);
  const cover = webp("source-" + id);
  const receipt = {
    "source-sha256": assetHash,
    "cover-sha256": hex(Buffer.from(cover)),
    "approved-public-cover": approved ? "true" : "false",
    territory: "US",
  };
  const key = `derived/epub-covers/${id}/${assetHash}.webp`;
  await PRIVATE.put(key, cover, { customMetadata: sidecarOnly ? {} : receipt });
  await PRIVATE.put(key + ".json", JSON.stringify(receipt));
  return { id, assetHash, coverSha: receipt["cover-sha256"] };
}
function bundle(entries) {
  const header = [];
  const bodies = [];
  for (const e of entries) {
    const row = (body, w, height = w * 1.5) => {
      bodies.push(body);
      return {
        width: w,
        height,
        bytes: body.length,
        sha256: e.badDigest ? "0".repeat(64) : hex(body),
      };
    };
    const variants = WIDTHS.map((w) => row(Buffer.from(webp(e.id + "@" + w)), w));
    const avifRows = WIDTHS.map((w) =>
      row(
        e.badAvif ? Buffer.from(webp(e.id + "#" + w)) : avif(e.id + "#" + w),
        w,
        e.avifHeight ? e.avifHeight : w * 1.5,
      ),
    );
    header.push({
      id: e.id,
      assetHash: e.assetHash,
      coverSha: e.coverSha,
      variants,
      ...(e.noAvif ? {} : { avif: avifRows }),
    });
    if (e.noAvif) bodies.splice(bodies.length - WIDTHS.length);
  }
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(json.length);
  return Buffer.concat([length, json, ...bodies]);
}
async function call(path, { method = "GET", body, auth, contentType } = {}) {
  const headers = { authorization: "Bearer " + (auth ?? (await token())) };
  if (body !== undefined) {
    headers["content-length"] = String(body.length);
    headers["content-type"] = contentType || "application/octet-stream";
  }
  return worker.fetch(
    new Request("https://cove-cover-cdn.test" + path, { method, headers, body }),
    env,
  );
}
const jsonCall = async (path, options) => {
  const response = await call(path, options);
  assert.equal(response.status, 200, path + " " + response.headers.get("x-cove-cover-stage"));
  return response.json();
};
const post = (path, value) =>
  jsonCall(path, {
    method: "POST",
    body: Buffer.from(JSON.stringify(value)),
    contentType: "application/json",
  });
const published = (id) => coverKeys(id).every((k) => PUBLIC.objects.has(k));
const nothingLeft = (id) => coverKeys(id).every((k) => !PUBLIC.objects.has(k));

// ------------------------------------------------------------------ identity
for (const [overrides, stage] of [
  [
    { workflow_ref: "JibrilMohamud/cove/.github/workflows/other.yml@refs/heads/main" },
    "workflow_ref",
  ],
  [
    {
      ref: "refs/heads/feature",
      workflow_ref: "JibrilMohamud/cove/.github/workflows/cove-cover-cdn.yml@refs/heads/feature",
    },
    "ref",
  ],
  [{ ref_protected: "false" }, "ref"],
  [{ aud: "cove-epub-cover-backfill" }, "audience"],
  [{ repository_id: "1" }, "repository"],
  [{ event_name: "pull_request" }, "event"],
  [{ exp: Math.floor(Date.now() / 1000) - 1 }, "token_time"],
]) {
  const response = await call("/status", { auth: await token(overrides) });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("x-cove-cover-stage"), stage);
}
const forged = (await token()).replace(/\.[^.]+$/, "." + b64(new Uint8Array(256)));
assert.equal(
  (await call("/status", { auth: forged })).headers.get("x-cove-cover-stage"),
  "signature",
);
assert.equal((await call("/status", { auth: "" })).status, 403);

// ------------------------------------------------------------------ plan
const a = await addPrivateCover("1342");
const b = await addPrivateCover("84", true, true); // receipt only in the sidecar
const c = await addPrivateCover("11"); // not eligible
const d = await addPrivateCover("98", false); // cover not approved for public use
owner.covers = { 1342: a.assetHash, 84: b.assetHash, 98: d.assetHash };
const plan = await jsonCall("/candidates");
assert.deepEqual(plan.items.map((i) => i.id).sort(), ["1342", "84"]);
assert.equal(plan.cursor, null);
assert.equal(plan.clock, owner.clock);

const source = await call(`/source/1342/${a.assetHash}`);
assert.equal(source.status, 200);
assert.equal(source.headers.get("x-cover-sha256"), a.coverSha);
assert.equal(
  (await call(`/source/98/${d.assetHash}`)).status,
  404,
  "unapproved covers are never handed out",
);
assert.equal((await call(`/source/11/${"f".repeat(64)}`)).status, 404);

// ------------------------------------------------------------------ publish
assert.equal(
  (
    await worker.fetch(
      new Request("https://x/publish", {
        method: "POST",
        headers: { authorization: "Bearer " + (await token()), "content-length": "4" },
        body: "abcd",
      }),
      { ...env, PURGE_TOKEN: "" },
    )
  ).headers.get("x-cove-cover-stage"),
  "purge_unconfigured",
  "nothing is published without a way to revoke it from the CDN",
);
owner.covers = { 1342: a.assetHash }; // 84 is withdrawn between planning and writing
let result = await jsonCall("/publish", { method: "POST", body: bundle([a, b, { ...c }]) });
assert.deepEqual(result.published, ["1342"]);
assert.deepEqual(result.skipped, { 84: "not_eligible", 11: "not_eligible" });
assert.ok(published("1342") && !published("84") && !published("11"));
const object = PUBLIC.objects.get(variantKey("1342", 480));
assert.equal(object.httpMetadata.contentType, "image/webp");
assert.equal(object.customMetadata.formats, "webp,avif", "the marker records both formats");
const avifObject = PUBLIC.objects.get(variantKey("1342", 240, "avif"));
assert.equal(avifObject.httpMetadata.contentType, "image/avif");
assert.equal(avifObject.httpMetadata.cacheControl, CACHE_CONTROL);
assert.equal(variantUrl("1342", 720, "avif"), "https://covers.covereads.com/v1/1342/720.avif");
assert.equal(object.httpMetadata.cacheControl, CACHE_CONTROL);
assert.equal(object.customMetadata["asset-sha256"], a.assetHash);
assert.deepEqual(purges.splice(0).sort(), coverUrls("1342").sort());
assert.equal(variantUrl("1342", 480), "https://covers.covereads.com/v1/1342/480.webp");

owner.covers = { 1342: a.assetHash, 84: b.assetHash };
result = await jsonCall("/publish", { method: "POST", body: bundle([{ ...b, badDigest: true }]) });
assert.deepEqual(result.skipped, { 84: "invalid_variant" });
result = await jsonCall("/publish", {
  method: "POST",
  body: bundle([{ ...b, coverSha: "e".repeat(64) }]),
});
assert.deepEqual(result.skipped, { 84: "cover_not_approved" });
// AVIF is required, must really be AVIF and must match the WebP dimensions.
for (const broken of [
  { ...b, noAvif: true },
  { ...b, avifHeight: 999 },
])
  assert.equal((await call("/publish", { method: "POST", body: bundle([broken]) })).status, 400);
result = await jsonCall("/publish", { method: "POST", body: bundle([{ ...b, badAvif: true }]) });
assert.deepEqual(result.skipped, { 84: "invalid_variant" });
assert.ok(nothingLeft("84"), "a cover with a bad AVIF is not published at all");
result = await jsonCall("/publish", { method: "POST", body: bundle([b]) });
assert.deepEqual(result.published, ["84"]);
purges.length = 0;
for (const broken of [Buffer.from("xx"), Buffer.concat([bundle([b]), Buffer.from("!")])])
  assert.equal((await call("/publish", { method: "POST", body: broken })).status, 400);
owner.asked.length = 0;
assert.deepEqual(
  (await jsonCall("/candidates")).items,
  [],
  "published covers are not planned again",
);
assert.ok(
  !owner.asked.includes("1342") && !owner.asked.includes("84"),
  "the scan does not re-check rights for covers already published",
);

// ------------------------------------------------------------------ adding AVIF
// A cover published before AVIF (WebP only, no "formats" on the marker) is
// planned again; publishing it adds AVIF without touching its WebP files.
for (const w of WIDTHS) PUBLIC.objects.delete(variantKey("84", w, "avif"));
const marker = PUBLIC.objects.get(variantKey("84", 480));
delete marker.customMetadata.formats;
const webpBefore = WIDTHS.map((w) => PUBLIC.objects.get(variantKey("84", w)).body);
const etagsBefore = WIDTHS.filter((w) => w !== 480).map(
  (w) => PUBLIC.objects.get(variantKey("84", w)).etag,
);
assert.deepEqual(
  (await jsonCall("/candidates")).items.map((i) => i.id),
  ["84"],
);
assert.deepEqual((await jsonCall("/coverage")).missing, 1);
purges.length = 0;
result = await jsonCall("/publish", { method: "POST", body: bundle([b]) });
assert.deepEqual(result.published, ["84"]);
assert.ok(published("84"));
assert.deepEqual(
  WIDTHS.map((w) => PUBLIC.objects.get(variantKey("84", w)).body),
  webpBefore,
  "WebP files keep their exact bytes",
);
assert.deepEqual(
  WIDTHS.filter((w) => w !== 480).map((w) => PUBLIC.objects.get(variantKey("84", w)).etag),
  etagsBefore,
  "only the marker is rewritten",
);
assert.equal(PUBLIC.objects.get(variantKey("84", 480)).customMetadata.formats, "webp,avif");
assert.deepEqual(
  purges.splice(0).sort(),
  WIDTHS.map((w) => variantUrl("84", w, "avif")).sort(),
  "only the new AVIF URLs are purged",
);
assert.deepEqual((await jsonCall("/candidates")).items, []);
assert.deepEqual(await jsonCall("/coverage"), { covers: 2, complete: 2, marked: 2, missing: 0 });

// ------------------------------------------------------------------ watcher
let tick = await watch(env);
assert.equal(tick.swept, true, "the first tick establishes the swept rights clock");
assert.equal(tick.withdrawn, 0);
assert.equal((await watch(env)).swept, false, "an unchanged clock does not sweep again");

// A rights withdrawal: the clock moves and 84 is no longer eligible.
owner.clock = "b".repeat(24);
owner.covers = { 1342: a.assetHash };
tick = await watch(env);
assert.equal(tick.swept, true);
assert.equal(tick.withdrawn, 1);
assert.ok(!published("84") && published("1342"));
assert.deepEqual(purges.splice(0).sort(), coverUrls("84").sort());

// The owner being unreachable never reads as "nothing is eligible".
owner.clock = "c".repeat(24);
owner.down = true;
tick = await watch(env);
assert.equal(tick.swept, false);
assert.ok(published("1342"));
owner.down = false;
owner.covers = { 1342: a.assetHash };
assert.equal((await watch(env)).swept, true);

// A failed purge is kept and retried on the next tick.
owner.covers = {};
owner.clock = "d".repeat(24);
purgeFails = true;
tick = await watch(env);
assert.equal(tick.withdrawn, 1);
assert.ok(!published("1342"), "the object is deleted even when the purge fails");
assert.equal(
  JSON.parse(new TextDecoder().decode(PRIVATE.objects.get("derived/cover-cdn/state.json").body))
    .pendingPurge.length,
  6,
);
purgeFails = false;
await watch(env);
assert.deepEqual(purges.splice(0).sort(), coverUrls("1342").sort());
assert.equal((await jsonCall("/status")).pendingPurge, 0);

// Overlapping ticks never sweep twice.
owner.clock = "e".repeat(24);
const both = await Promise.all([watch(env), watch(env)]);
assert.equal(both.filter((t) => t.swept).length, 1);

// ------------------------------------------------------------------ mass withdrawal guard
const many = [];
for (let i = 1000; i < 1040; i++) many.push(await addPrivateCover(String(i)));
owner.covers = Object.fromEntries(many.map((m) => [m.id, m.assetHash]));
for (let i = 0; i < many.length; i += 20)
  assert.equal(
    (await jsonCall("/publish", { method: "POST", body: bundle(many.slice(i, i + 20)) })).published
      .length,
    20,
  );
purges.length = 0;
await post("/sweep", {});
owner.covers = {}; // every cover "withdrawn" with no rights event
const state = JSON.parse(
  new TextDecoder().decode(PRIVATE.objects.get("derived/cover-cdn/state.json").body),
);
state.sweptAt = 0;
await PRIVATE.put("derived/cover-cdn/state.json", JSON.stringify(state));
tick = await watch(env);
assert.equal(tick.refused, 40);
assert.ok(
  many.every((m) => published(m.id)),
  "a faulty mass withdrawal is refused",
);
let status = await jsonCall("/status");
assert.equal(status.alert.kind, "mass_withdrawal_refused");
assert.equal((await watch(env)).swept, false, "a refusal is not retried every minute");
// The same mass withdrawal with a real rights event proceeds.
owner.clock = "f".repeat(24);
tick = await watch(env);
assert.equal(tick.withdrawn, 40);
assert.ok(many.every((m) => !published(m.id)));
await post("/acknowledge-alert", {});
assert.equal((await jsonCall("/status")).alert, null);

// ------------------------------------------------------------------ revoke and restore
const e = await addPrivateCover("2701");
owner.covers = { 2701: e.assetHash };
await jsonCall("/publish", { method: "POST", body: bundle([e]) });
purges.length = 0;
for (const bad of [
  { ids: ["2701"], reason: "" },
  { ids: [], reason: "takedown" },
  { ids: ["x"], reason: "takedown" },
])
  assert.equal(
    (
      await call("/revoke", {
        method: "POST",
        body: Buffer.from(JSON.stringify(bad)),
        contentType: "application/json",
      })
    ).status,
    400,
  );
result = await post("/revoke", { ids: ["2701"], reason: "Cover artwork takedown notice" });
assert.deepEqual(result.revoked, ["2701"]);
assert.equal(result.quarantined, 2);
assert.ok(!published("2701"));
assert.deepEqual(purges.splice(0).sort(), coverUrls("2701").sort());
assert.ok(
  ![...PRIVATE.objects.keys()].some((k) => k.startsWith("derived/epub-covers/2701/")),
  "the owner's private copy is quarantined",
);
assert.equal((await call(`/source/2701/${e.assetHash}`)).status, 404);
assert.deepEqual((await jsonCall("/candidates")).items, []);
await addPrivateCover("2701"); // even if the backfill re-derives it, it stays blocked
result = await jsonCall("/publish", { method: "POST", body: bundle([e]) });
assert.deepEqual(result.skipped, { 2701: "blocked" });
assert.equal((await jsonCall("/status")).blocked, 1);
// A blocked cover that is somehow published again is withdrawn by the sweep.
await PUBLIC.put(variantKey("2701", 480), webp("stray"), {
  customMetadata: { "asset-sha256": e.assetHash },
});
await PUBLIC.put(variantKey("2701", 720, "avif"), avif("stray"), {
  customMetadata: { "asset-sha256": e.assetHash },
});
await post("/sweep", {});
assert.ok(nothingLeft("2701"), "stray files in either format are withdrawn");
result = await post("/restore", { ids: ["2701"] });
assert.equal(result.objects, 2);
assert.equal((await jsonCall("/status")).blocked, 0);
assert.deepEqual(
  (await jsonCall("/candidates")).items.map((i) => i.id),
  ["2701"],
);

// ------------------------------------------------------------------ paging
for (let i = 3000; i < 3700; i++) await addPrivateCover(String(i));
owner.covers = {};
let cursor = "";
let pages = 0;
const callsBefore = owner.calls;
do {
  const page = await jsonCall(
    "/candidates" + (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
  );
  cursor = page.cursor || "";
  pages++;
} while (cursor);
assert.ok(pages >= 2, "private listing is paged");
assert.ok(owner.calls - callsBefore >= 3, "eligibility is asked in batches of at most 300");
// Shards scan only ids starting with their digit.
owner.covers = { 3001: hex("epub3001"), 2701: hex("epub2701") };
const shard3 = await jsonCall("/candidates?shard=3");
assert.deepEqual(
  shard3.items.map((i) => i.id),
  ["3001"],
);
assert.equal((await call("/candidates?shard=0")).status, 400);
assert.equal((await call("/nope")).status, 404);
console.log("cover CDN worker checks passed");
