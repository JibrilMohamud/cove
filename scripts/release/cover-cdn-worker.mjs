// Cove cover CDN publisher and rights-revocation watcher.
//
// Public covers live in the cove-public-cover-artwork bucket at
// https://covers.covereads.com/v1/<gutenbergId>/<width>.<webp|avif> and are cached by
// Cloudflare's CDN. Only covers the production rights owner currently allows
// are ever written there, and the watcher removes them again:
//   * every minute it reads the owner's rights clock (owner epoch, withdrawal
//     sequence and base-market state). Any change starts a full sweep.
//   * every six hours it sweeps anyway, for rights changes that are not
//     withdrawals (grant end dates, catalog suppression).
//   * a sweep re-checks every published cover against the owner and deletes
//     and purges (CDN, by URL) whatever is no longer eligible.
//   * an operator can revoke a cover immediately (POST /revoke). That also
//     quarantines the private derived cover, so the owner's own cover route
//     stops serving it, and blocks republication until it is restored.
// Writes and operator actions come only from the cove-cover-cdn workflow on
// the protected main branch, proven by a GitHub OIDC token.

export const WIDTHS = [240, 480, 720];
/** Every cover is published in both formats, or not at all. Browsers pick AVIF
 * through <picture>; WebP is the fallback and carries the marker. */
export const FORMATS = ["webp", "avif"];
export const MARKER_WIDTH = 480;
export const PUBLIC_ORIGIN = "https://covers.covereads.com";
export const CACHE_CONTROL =
  "public, max-age=3600, stale-while-revalidate=86400, s-maxage=31536000";
const PRIVATE_ROOT = "derived/epub-covers/";
const STATE_KEY = "derived/cover-cdn/state.json";
const BLOCKED_KEY = "derived/cover-cdn/blocked.json";
const QUARANTINE_ROOT = "derived/cover-cdn/quarantine/";
const ISSUER = "https://token.actions.githubusercontent.com";
const AUDIENCE = "cove-cover-cdn";
const WORKFLOW = "JibrilMohamud/cove/.github/workflows/cove-cover-cdn.yml@refs/heads/main";
const SWEEP_INTERVAL_MS = 6 * 60 * 60 * 1000;
const LEASE_MS = 14 * 60 * 1000;
const ELIGIBILITY_BATCH = 300;
/** Breathing room between rights batches: the owner's database also serves
 * the storefront, and a back-to-back stream of checks starves it. */
const ELIGIBILITY_PAUSE_MS = 150;
const MAX_PUBLISH_IDS = 25;
const MAX_VARIANT_BYTES = 400 * 1024;
const MASS_WITHDRAWAL_SHARE = 0.1;
const idPattern = /^[1-9][0-9]{0,9}$/;
const hashPattern = /^[a-f0-9]{64}$/;

export const variantKey = (id, width, format = "webp") => `v1/${id}/${width}.${format}`;
export const variantUrl = (id, width, format = "webp") =>
  `${PUBLIC_ORIGIN}/${variantKey(id, width, format)}`;
/** Every public object and URL of a cover, in all widths and formats. */
export const coverKeys = (id) =>
  FORMATS.flatMap((format) => WIDTHS.map((w) => variantKey(id, w, format)));
export const coverUrls = (id) =>
  FORMATS.flatMap((format) => WIDTHS.map((w) => variantUrl(id, w, format)));
const AVIF_URLS = (id) => WIDTHS.map((w) => variantUrl(id, w, "avif"));
/** The marker (480 WebP, written last) lists the formats published. */
const complete = (marker) => (marker?.customMetadata?.formats || "").split(",").includes("avif");

class StageError extends Error {
  constructor(stage, status = 403) {
    super(stage);
    this.stage = stage;
    this.status = status;
  }
}
const reply = (status, stage = "ok") =>
  new Response(null, {
    status,
    headers: { "x-cove-cover-stage": stage, "cache-control": "no-store" },
  });
const json = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });
const log = (event, fields = {}) => console.log(JSON.stringify({ event, ...fields }));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const decode = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const decodeJson = (s) => JSON.parse(new TextDecoder().decode(decode(s)));
export const sha256 = async (bytes) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");

// ---------------------------------------------------------------- identity
let jwks;
let jwksExpires = 0;
function claim(ok, stage) {
  if (!ok) throw new StageError(stage);
}
export async function authorize(request, now = Math.floor(Date.now() / 1000)) {
  const header = request.headers.get("authorization") || "";
  claim(header.startsWith("Bearer ") && header.length <= 12000, "missing_bearer");
  const parts = header.slice(7).split(".");
  claim(parts.length === 3, "invalid_token");
  let h, p;
  try {
    h = decodeJson(parts[0]);
    p = decodeJson(parts[1]);
  } catch {
    throw new StageError("invalid_token");
  }
  claim(h.alg === "RS256" && typeof h.kid === "string", "algorithm");
  claim(p.iss === ISSUER, "issuer");
  claim(p.aud === AUDIENCE, "audience");
  claim(
    String(p.repository_id) === "1394654429" && p.repository === "JibrilMohamud/cove",
    "repository",
  );
  claim(p.ref === "refs/heads/main" && String(p.ref_protected) === "true", "ref");
  claim(p.workflow_ref === WORKFLOW, "workflow_ref");
  claim(["schedule", "workflow_dispatch"].includes(p.event_name), "event");
  claim(
    Number.isFinite(p.exp) && Number.isFinite(p.nbf) && p.exp > now && p.nbf <= now + 15,
    "token_time",
  );
  try {
    if (!jwks || jwksExpires < now || !jwks.some((k) => k.kid === h.kid)) {
      const r = await fetch(ISSUER + "/.well-known/jwks", {
        signal: AbortSignal.timeout(10000),
        headers: { accept: "application/json" },
      });
      if (!r.ok) throw new StageError("jwks_http", 503);
      const body = await r.json();
      if (!Array.isArray(body.keys)) throw new StageError("jwks_invalid", 503);
      jwks = body.keys;
      jwksExpires = now + 600;
    }
    const jwk = jwks.find((k) => k.kid === h.kid && k.kty === "RSA");
    claim(!!jwk, "signing_key");
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    claim(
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
  return { actor: String(p.actor || ""), runId: String(p.run_id || "") };
}

// ---------------------------------------------------------------- rights
/** The owner's answer: { clock, covers: { id: assetHash } }. Retries the
 * owner's rate limit and transient failures; never treats a failure as
 * "nothing is eligible". */
export async function eligibility(env, ids) {
  for (const id of ids) if (!idPattern.test(id)) throw new StageError("invalid_id", 400);
  const url = new URL(
    "/api/fore/covers/eligibility",
    env.COVE_ORIGIN || "https://www.covereads.com",
  );
  if (ids.length) url.searchParams.set("ids", ids.join(","));
  for (let attempt = 0; attempt < 6; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: { accept: "application/json", "user-agent": "CoveCoverCdn/1.0" },
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      response = null;
    }
    if (response?.ok) {
      const body = await response.json();
      if (
        typeof body?.clock !== "string" ||
        !/^[a-f0-9]{24}$/.test(body.clock) ||
        !body.covers ||
        typeof body.covers !== "object"
      )
        throw new StageError("eligibility_invalid", 503);
      const covers = {};
      for (const [id, hash] of Object.entries(body.covers))
        if (ids.includes(id) && hashPattern.test(String(hash))) covers[id] = hash;
      return { clock: body.clock, covers };
    }
    if (response && ![429, 500, 502, 503, 504].includes(response.status))
      throw new StageError("eligibility_" + response.status, 503);
    await sleep(Math.min(20000, 1000 * 2 ** attempt));
  }
  throw new StageError("eligibility_unavailable", 503);
}

async function eligibilityMany(env, ids, clock) {
  const covers = {};
  for (let i = 0; i < ids.length; i += ELIGIBILITY_BATCH) {
    if (i) await sleep(ELIGIBILITY_PAUSE_MS);
    const answer = await eligibility(env, ids.slice(i, i + ELIGIBILITY_BATCH));
    if (clock && answer.clock !== clock) throw new StageError("rights_clock_moved", 409);
    clock = answer.clock;
    Object.assign(covers, answer.covers);
  }
  return { clock, covers };
}

// ---------------------------------------------------------------- state
async function readJson(bucket, key, fallback) {
  const object = await bucket.get(key);
  if (!object) return { value: fallback, etag: null };
  return { value: await object.json(), etag: object.etag };
}
/** Conditional write: false when someone else wrote first. */
async function writeJson(bucket, key, value, etag) {
  const options = { httpMetadata: { contentType: "application/json" } };
  // A first write is unconditional; every later write must match the etag read.
  if (etag) options.onlyIf = { etagMatches: etag };
  return !!(await bucket.put(key, JSON.stringify(value), options));
}
async function updateJson(bucket, key, fallback, change) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { value, etag } = await readJson(bucket, key, fallback);
    const next = change(structuredClone(value));
    if (await writeJson(bucket, key, next, etag)) return next;
    await sleep(50 * (attempt + 1));
  }
  throw new StageError("state_contended", 503);
}
const blockedIds = async (env) =>
  new Set(Object.keys((await readJson(env.PRIVATE, BLOCKED_KEY, {})).value));

// ---------------------------------------------------------------- CDN
export async function purge(env, urls) {
  if (!urls.length) return;
  if (!env.PURGE_TOKEN || !/^[a-f0-9]{32}$/.test(env.ZONE_ID || ""))
    throw new StageError("purge_unconfigured", 503);
  for (let i = 0; i < urls.length; i += 100) {
    const files = urls.slice(i, i + 100);
    let ok = false;
    for (let attempt = 0; attempt < 5 && !ok; attempt++) {
      const response = await fetch(
        `https://api.cloudflare.com/client/v4/zones/${env.ZONE_ID}/purge_cache`,
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + env.PURGE_TOKEN,
            "content-type": "application/json",
          },
          body: JSON.stringify({ files }),
          signal: AbortSignal.timeout(20000),
        },
      ).catch(() => null);
      ok = !!response?.ok && (await response.json().catch(() => null))?.success === true;
      if (!ok) await sleep(1000 * 2 ** attempt);
    }
    if (!ok) throw new StageError("purge_failed", 503);
  }
}

/** Delete first, then purge: a purge before the delete would let the edge
 * fetch the still-present object again. Failed purges are kept and retried
 * by the next watcher tick. */
export async function withdraw(env, ids, reason) {
  if (!ids.length) return;
  const keys = ids.flatMap(coverKeys);
  for (let i = 0; i < keys.length; i += 1000) await env.PUBLIC.delete(keys.slice(i, i + 1000));
  const urls = ids.flatMap(coverUrls);
  try {
    await purge(env, urls);
  } catch (error) {
    await updateJson(env.PRIVATE, STATE_KEY, {}, (state) => {
      state.pendingPurge = [...new Set([...(state.pendingPurge || []), ...urls])].slice(0, 50000);
      return state;
    });
    log("cover_cdn_purge_deferred", { count: urls.length, stage: error.stage || "error" });
  }
  log("cover_cdn_withdrawn", { count: ids.length, reason });
}

// ---------------------------------------------------------------- private covers
async function approvedPrivateCover(env, id, assetHash) {
  const key = PRIVATE_ROOT + id + "/" + assetHash + ".webp";
  const object = await env.PRIVATE.head(key);
  if (!object) return null;
  let receipt = object.customMetadata || {};
  if (receipt["source-sha256"] !== assetHash) {
    const sidecar = await env.PRIVATE.get(key + ".json");
    if (!sidecar || sidecar.size > 4096) return null;
    receipt = await sidecar.json();
  }
  if (
    receipt["source-sha256"] !== assetHash ||
    receipt["approved-public-cover"] !== "true" ||
    receipt.territory !== "US" ||
    !hashPattern.test(receipt["cover-sha256"] || "")
  )
    return null;
  return { key, coverSha: receipt["cover-sha256"], size: object.size };
}

/** One page of the private derived covers, reduced to the ones that are
 * eligible now and not already published from the same approved cover. */
/** `shard` (1-9) limits the scan to ids starting with that digit, so the
 * publish workflow can run nine scans side by side. */
async function candidates(env, cursor, shard) {
  if (shard && !/^[1-9]$/.test(shard)) throw new StageError("invalid_shard", 400);
  const page = await env.PRIVATE.list({
    prefix: PRIVATE_ROOT + (shard || ""),
    cursor: cursor || undefined,
    limit: 1000,
  });
  const found = new Map();
  for (const object of page.objects) {
    const match = object.key
      .slice(PRIVATE_ROOT.length)
      .match(/^([1-9][0-9]{0,9})\/([a-f0-9]{64})\.webp$/);
    if (match) found.set(match[1], [...(found.get(match[1]) || []), match[2]]);
  }
  const ids = [...found.keys()];
  const blocked = await blockedIds(env);
  // A cover already published from one of these source covers needs no new
  // rights check here: keeping published covers eligible is the watcher's
  // job. This keeps the daily scan from re-checking every title against the
  // owner's database, which is shared with the storefront.
  const unpublished = [];
  for (let i = 0; i < ids.length; i += 50)
    unpublished.push(
      ...(
        await Promise.all(
          ids.slice(i, i + 50).map(async (id) => {
            const marker = await env.PUBLIC.head(variantKey(id, MARKER_WIDTH));
            const asset = marker?.customMetadata?.["asset-sha256"];
            return asset && found.get(id).includes(asset) && complete(marker) ? null : id;
          }),
        )
      ).filter(Boolean),
    );
  const { clock, covers } = unpublished.length
    ? await eligibilityMany(env, unpublished)
    : await eligibility(env, []);
  const items = [];
  const eligibleIds = unpublished.filter(
    (id) => covers[id] && found.get(id).includes(covers[id]) && !blocked.has(id),
  );
  for (let i = 0; i < eligibleIds.length; i += 50) {
    const rows = await Promise.all(
      eligibleIds.slice(i, i + 50).map(async (id) => {
        const assetHash = covers[id];
        const cover = await approvedPrivateCover(env, id, assetHash);
        if (!cover) return null;
        const published = await env.PUBLIC.head(variantKey(id, MARKER_WIDTH));
        if (
          published?.customMetadata?.["cover-sha256"] === cover.coverSha &&
          published?.customMetadata?.["asset-sha256"] === assetHash &&
          complete(published)
        )
          return null;
        return { id, assetHash, coverSha: cover.coverSha };
      }),
    );
    items.push(...rows.filter(Boolean));
  }
  return { clock, cursor: page.truncated ? page.cursor : null, scanned: ids.length, items };
}

// ---------------------------------------------------------------- publish
/** Bundle: 4-byte big-endian header length, JSON header, then the variant
 * bodies in header order (each entry's WebP variants, then its AVIF ones).
 * Header: [{ id, assetHash, coverSha, variants: [{ width, height, bytes,
 * sha256 }], avif: [same, one per width, same dimensions] }]. */
export function parseBundle(buffer) {
  const view = new DataView(buffer);
  if (buffer.byteLength < 4) throw new StageError("bundle_invalid", 400);
  const length = view.getUint32(0);
  if (length < 2 || length > 64 * 1024 || 4 + length > buffer.byteLength)
    throw new StageError("bundle_invalid", 400);
  let header;
  try {
    header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length)));
  } catch {
    throw new StageError("bundle_invalid", 400);
  }
  if (!Array.isArray(header) || !header.length || header.length > MAX_PUBLISH_IDS)
    throw new StageError("bundle_invalid", 400);
  let offset = 4 + length;
  const seen = new Set();
  const entries = header.map((entry) => {
    if (
      !entry ||
      !idPattern.test(entry.id) ||
      seen.has(entry.id) ||
      !hashPattern.test(entry.assetHash) ||
      !hashPattern.test(entry.coverSha) ||
      !Array.isArray(entry.variants) ||
      entry.variants.length !== WIDTHS.length ||
      !Array.isArray(entry.avif) ||
      entry.avif.length !== WIDTHS.length
    )
      throw new StageError("bundle_invalid", 400);
    seen.add(entry.id);
    const read = (variant, index, format) => {
      const { width, height, bytes, sha256: digest } = variant || {};
      if (
        !Number.isInteger(width) ||
        width < 16 ||
        width > WIDTHS[index] ||
        !Number.isInteger(height) ||
        height < 16 ||
        height > 4 * WIDTHS[index] ||
        !Number.isInteger(bytes) ||
        bytes < 16 ||
        bytes > MAX_VARIANT_BYTES ||
        !hashPattern.test(digest || "") ||
        offset + bytes > buffer.byteLength
      )
        throw new StageError("bundle_invalid", 400);
      const body = buffer.slice(offset, offset + bytes);
      offset += bytes;
      return { slot: WIDTHS[index], format, width, height, digest, body };
    };
    const variants = entry.variants.map((v, i) => read(v, i, "webp"));
    const avif = entry.avif.map((v, i) => read(v, i, "avif"));
    // Both formats show the same picture at the same size.
    if (avif.some((v, i) => v.width !== variants[i].width || v.height !== variants[i].height))
      throw new StageError("bundle_invalid", 400);
    return {
      id: entry.id,
      assetHash: entry.assetHash,
      coverSha: entry.coverSha,
      variants,
      avif,
    };
  });
  if (offset !== buffer.byteLength) throw new StageError("bundle_invalid", 400);
  return entries;
}

const isWebp = (body) => {
  const bytes = new Uint8Array(body);
  const tag = (start) => String.fromCharCode(...bytes.slice(start, start + 4));
  return bytes.length >= 16 && tag(0) === "RIFF" && tag(8) === "WEBP";
};
/** An ISO-BMFF file whose ftyp box names the AVIF brand. */
const isAvif = (body) => {
  const bytes = new Uint8Array(body);
  if (bytes.length < 16) return false;
  const tag = (start) => String.fromCharCode(...bytes.slice(start, start + 4));
  const size = new DataView(body).getUint32(0);
  if (tag(4) !== "ftyp" || size < 16 || size > Math.min(bytes.length, 256)) return false;
  for (let at = 8; at + 4 <= size; at += 4) if (at !== 12 && tag(at) === "avif") return true;
  return false;
};
const validBody = (variant) => (variant.format === "avif" ? isAvif : isWebp)(variant.body);

async function publish(env, buffer) {
  if (!env.PURGE_TOKEN) throw new StageError("purge_unconfigured", 503);
  const entries = parseBundle(buffer);
  const blocked = await blockedIds(env);
  // The rights check happens here, at write time, not at planning time.
  const { clock, covers } = await eligibility(
    env,
    entries.map((e) => e.id),
  );
  const skipped = {};
  const metadata = (entry, variant) => ({
    "asset-sha256": entry.assetHash,
    "cover-sha256": entry.coverSha,
    width: String(variant.width),
    height: String(variant.height),
    "rights-clock": clock,
    ...(variant.slot === MARKER_WIDTH && variant.format === "webp"
      ? { formats: FORMATS.join(",") }
      : {}),
  });
  const write = (entry, variant, body = variant.body) =>
    env.PUBLIC.put(variantKey(entry.id, variant.slot, variant.format), body, {
      httpMetadata: { contentType: "image/" + variant.format, cacheControl: CACHE_CONTROL },
      customMetadata: metadata(entry, variant),
    });
  // URLs to purge for each written cover: all of them, or only the new AVIF
  // ones when the cover's WebP files were already published from this cover.
  const purgeUrls = {};
  // Entries are independent, so they are checked and written concurrently.
  const outcomes = await Promise.all(
    entries.map(async (entry) => {
      if (blocked.has(entry.id)) return ((skipped[entry.id] = "blocked"), null);
      if (covers[entry.id] !== entry.assetHash) return ((skipped[entry.id] = "not_eligible"), null);
      const cover = await approvedPrivateCover(env, entry.id, entry.assetHash);
      if (!cover || cover.coverSha !== entry.coverSha)
        return ((skipped[entry.id] = "cover_not_approved"), null);
      for (const variant of [...entry.variants, ...entry.avif])
        if (!validBody(variant) || (await sha256(variant.body)) !== variant.digest)
          return ((skipped[entry.id] = "invalid_variant"), null);
      const marker = entry.variants.find((v) => v.slot === MARKER_WIDTH);
      const current = await env.PUBLIC.get(variantKey(entry.id, MARKER_WIDTH));
      const fromThisCover = (object) =>
        object?.customMetadata?.["asset-sha256"] === entry.assetHash &&
        object?.customMetadata?.["cover-sha256"] === entry.coverSha;
      // Every WebP width must already come from this very cover.
      const sameCover =
        fromThisCover(current) &&
        (
          await Promise.all(
            WIDTHS.filter((w) => w !== MARKER_WIDTH).map((w) =>
              env.PUBLIC.head(variantKey(entry.id, w)),
            ),
          )
        ).every(fromThisCover);
      if (sameCover) {
        // Adding AVIF to a published cover: its WebP files stay byte for byte
        // (no purge, no cache churn); the marker is rewritten with its own
        // bytes only to record the new format, after the AVIF files exist.
        const body = await current.arrayBuffer();
        await Promise.all(entry.avif.map((v) => write(entry, v)));
        await write(entry, marker, body);
        purgeUrls[entry.id] = AVIF_URLS(entry.id);
        return entry.id;
      }
      await current?.body?.cancel?.();
      // The marker goes last: a half-written cover is retried next run.
      await Promise.all(
        [...entry.variants, ...entry.avif].filter((v) => v !== marker).map((v) => write(entry, v)),
      );
      await write(entry, marker);
      purgeUrls[entry.id] = coverUrls(entry.id);
      return entry.id;
    }),
  );
  const published = outcomes.filter(Boolean);
  // A previous cover (or a cached 404) may sit at these URLs.
  await purge(
    env,
    published.flatMap((id) => purgeUrls[id]),
  );
  // A withdrawal that landed during this request is swept by the watcher;
  // make sure it sees these covers by re-reading the clock now.
  const after = await eligibility(env, []);
  if (after.clock !== clock) await forceSweep(env);
  return { clock, published, skipped };
}

// ---------------------------------------------------------------- revoke
async function quarantine(env, id, restore = false) {
  const [from, to] = restore
    ? [QUARANTINE_ROOT + id + "/", PRIVATE_ROOT + id + "/"]
    : [PRIVATE_ROOT + id + "/", QUARANTINE_ROOT + id + "/"];
  let cursor;
  let moved = 0;
  do {
    const page = await env.PRIVATE.list({
      prefix: from,
      cursor,
      limit: 1000,
      include: ["httpMetadata", "customMetadata"],
    });
    for (const object of page.objects) {
      const body = await env.PRIVATE.get(object.key);
      if (!body) continue;
      await env.PRIVATE.put(to + object.key.slice(from.length), body.body, {
        httpMetadata: object.httpMetadata,
        customMetadata: object.customMetadata,
      });
      await env.PRIVATE.delete(object.key);
      moved++;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return moved;
}

async function revoke(env, body, identity) {
  const ids = Array.isArray(body?.ids) ? body.ids : [];
  const reason = String(body?.reason || "").slice(0, 300);
  if (!ids.length || ids.length > 500 || ids.some((id) => !idPattern.test(id)) || reason.length < 3)
    throw new StageError("revoke_invalid", 400);
  const at = new Date().toISOString();
  await updateJson(env.PRIVATE, BLOCKED_KEY, {}, (blocked) => {
    for (const id of ids) blocked[id] = { at, reason, actor: identity.actor, run: identity.runId };
    return blocked;
  });
  await withdraw(env, ids, "manual");
  let quarantined = 0;
  for (const id of ids) quarantined += await quarantine(env, id);
  return { revoked: ids, quarantined };
}

async function restore(env, body) {
  const ids = Array.isArray(body?.ids) ? body.ids : [];
  if (!ids.length || ids.length > 500 || ids.some((id) => !idPattern.test(id)))
    throw new StageError("restore_invalid", 400);
  let restored = 0;
  for (const id of ids) restored += await quarantine(env, id, true);
  await updateJson(env.PRIVATE, BLOCKED_KEY, {}, (blocked) => {
    for (const id of ids) delete blocked[id];
    return blocked;
  });
  return { restored: ids, objects: restored };
}

// ---------------------------------------------------------------- sweep
async function forceSweep(env) {
  await updateJson(env.PRIVATE, STATE_KEY, {}, (state) => {
    state.sweptAt = 0;
    return state;
  });
}

/** Every published cover, with the asset it was derived from. */
async function publishedCovers(env) {
  const published = new Map();
  let cursor;
  do {
    const page = await env.PUBLIC.list({
      prefix: "v1/",
      cursor,
      limit: 1000,
      include: ["customMetadata"],
    });
    for (const object of page.objects) {
      const match = object.key.match(/^v1\/([1-9][0-9]{0,9})\/([0-9]+)\.(?:webp|avif)$/);
      if (!match) continue;
      const asset = object.customMetadata?.["asset-sha256"] || "";
      const known = published.get(match[1]);
      // Mixed assets across widths count as "unknown", so they are re-checked.
      published.set(match[1], known === undefined || known === asset ? asset : "");
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return published;
}

/** How many published covers have every width in both formats. The site
 * asks for AVIF only once this reports none missing. */
export async function coverage(env) {
  const files = new Map();
  let cursor;
  let marked = 0;
  do {
    const page = await env.PUBLIC.list({
      prefix: "v1/",
      cursor,
      limit: 1000,
      include: ["customMetadata"],
    });
    for (const object of page.objects) {
      const match = object.key.match(/^v1\/([1-9][0-9]{0,9})\/([0-9]+)\.(webp|avif)$/);
      if (!match) continue;
      files.set(match[1], (files.get(match[1]) || 0) + 1);
      if (match[2] === String(MARKER_WIDTH) && match[3] === "webp" && complete(object)) marked++;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  const full = WIDTHS.length * FORMATS.length;
  const covers = files.size;
  const completeCovers = [...files.values()].filter((n) => n === full).length;
  return { covers, complete: completeCovers, marked, missing: covers - completeCovers };
}

export async function sweep(env, previousClock) {
  const started = Date.now();
  const { clock: startClock } = await eligibility(env, []);
  const published = await publishedCovers(env);
  const ids = [...published.keys()];
  const blocked = await blockedIds(env);
  const { covers } = await eligibilityMany(env, ids, startClock);
  const stale = ids.filter(
    (id) => blocked.has(id) || !covers[id] || covers[id] !== published.get(id),
  );
  const rightsEvent = previousClock && previousClock !== startClock;
  if (stale.length > Math.max(25, ids.length * MASS_WITHDRAWAL_SHARE) && !rightsEvent) {
    // A sudden mass withdrawal without any rights event looks like a fault in
    // the rights answer, not a decision. Refuse, and say so loudly.
    log("cover_cdn_mass_withdrawal_refused", { stale: stale.length, published: ids.length });
    await updateJson(env.PRIVATE, STATE_KEY, {}, (state) => {
      state.alert = {
        at: new Date().toISOString(),
        kind: "mass_withdrawal_refused",
        stale: stale.length,
        published: ids.length,
      };
      return state;
    });
    return {
      clock: startClock,
      published: ids.length,
      withdrawn: 0,
      refused: stale.length,
      started,
    };
  }
  await withdraw(env, stale, rightsEvent ? "rights_event" : "periodic");
  const { clock: endClock } = await eligibility(env, []);
  if (endClock !== startClock) throw new StageError("rights_clock_moved", 409);
  log("cover_cdn_sweep", {
    published: ids.length,
    withdrawn: stale.length,
    ms: Date.now() - started,
  });
  return {
    clock: startClock,
    published: ids.length - stale.length,
    withdrawn: stale.length,
    started,
  };
}

export async function watch(env) {
  const { value: state, etag } = await readJson(env.PRIVATE, STATE_KEY, {});
  if (state.pendingPurge?.length) {
    try {
      await purge(env, state.pendingPurge);
      await updateJson(env.PRIVATE, STATE_KEY, {}, (next) => {
        next.pendingPurge = (next.pendingPurge || []).filter(
          (url) => !state.pendingPurge.includes(url),
        );
        return next;
      });
    } catch (error) {
      log("cover_cdn_purge_retry_failed", { stage: error.stage || "error" });
    }
  }
  let clock;
  try {
    ({ clock } = await eligibility(env, []));
  } catch (error) {
    // An unreachable owner never reads as "nothing is eligible": wait.
    log("cover_cdn_owner_unavailable", { stage: error.stage || "error" });
    return { swept: false, failed: error.stage || "error" };
  }
  const due = clock !== state.clock || Date.now() - (state.sweptAt || 0) > SWEEP_INTERVAL_MS;
  if (!due || (state.leaseUntil || 0) > Date.now()) return { swept: false, clock };
  // Take the lease with a conditional write, so overlapping ticks never sweep twice.
  const leased = { ...state, leaseUntil: Date.now() + LEASE_MS };
  if (!(await writeJson(env.PRIVATE, STATE_KEY, leased, etag))) return { swept: false, clock };
  try {
    const result = await sweep(env, state.clock);
    await updateJson(env.PRIVATE, STATE_KEY, {}, (next) => {
      next.leaseUntil = 0;
      // A refused sweep is not retried every minute: the alert stands until an
      // operator acknowledges it, and a real rights event sweeps normally.
      next.clock = result.clock;
      next.sweptAt = result.started;
      next.lastSweep = {
        at: new Date(result.started).toISOString(),
        published: result.published,
        withdrawn: result.withdrawn,
        refused: result.refused || 0,
      };
      return next;
    });
    return { swept: true, ...result };
  } catch (error) {
    await updateJson(env.PRIVATE, STATE_KEY, {}, (next) => {
      next.leaseUntil = 0;
      return next;
    });
    log("cover_cdn_sweep_failed", { stage: error.stage || "error" });
    return { swept: false, clock, failed: error.stage || "error" };
  }
}

// ---------------------------------------------------------------- entry
async function readBody(request, limit) {
  const length = Number(request.headers.get("content-length"));
  if (!Number.isInteger(length) || length < 1 || length > limit)
    throw new StageError("body_size", 413);
  const body = await request.arrayBuffer();
  if (body.byteLength !== length) throw new StageError("body_size", 400);
  return body;
}

export default {
  async fetch(request, env) {
    try {
      const identity = await authorize(request);
      const url = new URL(request.url);
      const path = url.pathname;
      if (request.method === "GET" && path === "/candidates")
        return json(
          await candidates(env, url.searchParams.get("cursor"), url.searchParams.get("shard")),
        );
      const source = path.match(/^\/source\/([1-9][0-9]{0,9})\/([a-f0-9]{64})$/);
      if (request.method === "GET" && source) {
        const cover = await approvedPrivateCover(env, source[1], source[2]);
        if (!cover || cover.size > 512 * 1024) return reply(404, "cover_not_approved");
        const object = await env.PRIVATE.get(cover.key);
        if (!object) return reply(404, "cover_missing");
        return new Response(object.body, {
          headers: {
            "content-type": "image/webp",
            "cache-control": "no-store",
            "x-cover-sha256": cover.coverSha,
          },
        });
      }
      if (request.method === "POST" && path === "/publish")
        return json(await publish(env, await readBody(request, 8 * 1024 * 1024)));
      if (request.method === "POST" && (path === "/revoke" || path === "/restore")) {
        let body;
        try {
          body = JSON.parse(new TextDecoder().decode(await readBody(request, 64 * 1024)));
        } catch (error) {
          if (error instanceof StageError) throw error;
          throw new StageError("json_invalid", 400);
        }
        return json(
          path === "/revoke" ? await revoke(env, body, identity) : await restore(env, body),
        );
      }
      if (request.method === "POST" && path === "/sweep") {
        await forceSweep(env);
        return json(await watch(env));
      }
      if (request.method === "GET" && path === "/coverage") return json(await coverage(env));
      if (request.method === "GET" && path === "/status") {
        const { value: state } = await readJson(env.PRIVATE, STATE_KEY, {});
        const { clock } = await eligibility(env, []);
        return json({
          clock,
          sweptClock: state.clock || null,
          lastSweep: state.lastSweep || null,
          pendingPurge: state.pendingPurge?.length || 0,
          alert: state.alert || null,
          purgeConfigured: !!env.PURGE_TOKEN,
          blocked: (await blockedIds(env)).size,
        });
      }
      if (request.method === "POST" && path === "/acknowledge-alert") {
        await updateJson(env.PRIVATE, STATE_KEY, {}, (state) => {
          delete state.alert;
          return state;
        });
        return json({ ok: true });
      }
      return reply(404, "route");
    } catch (error) {
      if (error instanceof StageError) return reply(error.status, error.stage);
      log("cover_cdn_exception", { message: String(error?.message || error).slice(0, 200) });
      return reply(503, "exception");
    }
  },
  async scheduled(_event, env) {
    await watch(env).catch((error) =>
      log("cover_cdn_watch_failed", { stage: error?.stage || "error" }),
    );
  },
};
