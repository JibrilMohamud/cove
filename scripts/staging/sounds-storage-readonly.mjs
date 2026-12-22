import assert from "node:assert/strict";

export const soundsAccount = "d26430caa63ec55f6612e32f36aca5e9";
export const soundsBucket = "cove-sounds-private-presentation";
export const soundsNamespace = "544267f3cf604c1d8976f1b06d258e24";
export const soundsSlugs = Object.freeze([
  "gothic-hour",
  "letters-never-sent",
  "beyond-the-old-woods",
  "rainlit-library",
  "the-long-voyage",
  "after-the-last-page",
]);
const maxBytes = 96 * 1024;
const root = "https://api.cloudflare.com/client/v4/accounts/" + soundsAccount;
export function soundsObjectPath(slug) {
  assert.ok(soundsSlugs.includes(slug), "Unreviewed Sounds station");
  return "/r2/buckets/" + soundsBucket + "/objects/sounds/v1/US/" + slug + ".json";
}
export function soundsHotPath(slug) {
  assert.ok(soundsSlugs.includes(slug), "Unreviewed Sounds station");
  return (
    "/storage/kv/namespaces/" +
    soundsNamespace +
    "/values/" +
    encodeURIComponent("sounds/v1/US/" + slug + ".json")
  );
}
async function boundedText(response, bound) {
  assert.equal(response.status, 200, "Read-only Sounds resource unavailable");
  const length = response.headers.get("content-length");
  if (length !== null) assert.ok(/^\d+$/.test(length) && Number(length) <= bound);
  const reader = response.body?.getReader();
  assert.ok(reader, "Missing Sounds resource body");
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > bound) {
        await reader.cancel();
        throw Error("Sounds resource exceeds reviewed bound");
      }
      chunks.push(item.value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export async function inspectSoundsStorage({
  dataToken,
  metadataToken,
  send = fetch,
  now = Date.now,
}) {
  assert.ok(typeof dataToken === "string" && dataToken.length >= 20);
  assert.ok(typeof metadataToken === "string" && metadataToken.length >= 20);
  assert.notEqual(dataToken, metadataToken, "Independent storage and metadata readers required");
  const metadataPaths = new Set([
    "/workers/scripts/cove-persistence-backend/settings",
    "/workers/scripts/cove-sounds-publication/schedules",
  ]);
  async function request(path, token) {
    assert.ok(
      metadataPaths.has(path) ||
        soundsSlugs.some((slug) => path === soundsObjectPath(slug) || path === soundsHotPath(slug)),
      "Unreviewed read-only Sounds path",
    );
    return send(root + path, {
      method: "GET",
      headers: token ? { authorization: "Bearer " + token } : {},
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  }
  async function metadata(path) {
    const body = JSON.parse(await boundedText(await request(path, metadataToken), 256 * 1024));
    assert.equal(body.success, true, "Sounds metadata read rejected");
    return body.result;
  }
  const settings = await metadata("/workers/scripts/cove-persistence-backend/settings");
  const bindings = settings.bindings || [];
  assert.equal(bindings.find((b) => b.name === "SOUNDS_PRESENTATION")?.bucket_name, soundsBucket);
  assert.equal(
    bindings.find((b) => b.name === "SOUNDS_PRESENTATION_KV")?.namespace_id,
    soundsNamespace,
  );
  assert.ok(bindings.some((b) => b.name === "SOUNDS_ANALYTICS"));
  const schedule = await metadata("/workers/scripts/cove-sounds-publication/schedules");
  assert.deepEqual(
    schedule.schedules.map((s) => s.cron),
    ["11,41 * * * *"],
  );
  const rows = [];
  for (const slug of soundsSlugs) {
    const durable = await boundedText(await request(soundsObjectPath(slug), dataToken), maxBytes);
    const hot = await boundedText(await request(soundsHotPath(slug), dataToken), maxBytes);
    assert.equal(durable === hot, true, "Sounds durable/hot snapshot mismatch");
    let record;
    try {
      record = JSON.parse(durable);
    } catch {
      throw Error("Malformed Sounds snapshot");
    }
    const at = now();
    assert.ok(
      record?.schema === "cove.sounds.station.v1" &&
        record.territory === "US" &&
        record.slug === slug &&
        Number.isSafeInteger(record.expiresAt) &&
        record.expiresAt > at &&
        record.expiresAt < at + 90 * 60_000 &&
        Array.isArray(record.recordings) &&
        record.recordings.length <= 8 &&
        Array.isArray(record.candidateProductIds) &&
        record.candidateProductIds.length <= 12 &&
        record.recordings.every(
          (r) =>
            r &&
            typeof r.id === "string" &&
            r.audioUrl === "/api/fore/soundtracks/recordings/" + r.id + "/audio",
        ),
      "Stale or invalid Sounds snapshot",
    );
    rows.push({ slug, recordings: record.recordings.length });
  }
  assert.equal(rows.length, 6);
  assert.equal(new Set(rows.map((r) => r.slug)).size, 6);
  assert.ok(rows.reduce((n, r) => n + r.recordings, 0) > 0, "No current Sounds recordings");
  for (const path of [soundsObjectPath(soundsSlugs[0]), soundsHotPath(soundsSlugs[0])]) {
    const response = await request(path, "");
    assert.ok([401, 403].includes(response.status), "Anonymous private storage read accepted");
    await response.body?.cancel();
  }
  return {
    schema: "cove.sounds.readonly-storage-observation.v1",
    rows,
    workerDeployments: 0,
    storageMutations: 0,
    privateStorageAnonymousDenied: true,
  };
}
