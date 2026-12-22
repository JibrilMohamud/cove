import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  inspectSoundsStorage,
  soundsAccount,
  soundsBucket,
  soundsNamespace,
  soundsSlugs,
  soundsObjectPath,
  soundsHotPath,
} from "./sounds-storage-readonly.mjs";

const dataToken = "d".repeat(32),
  metadataToken = "m".repeat(32),
  at = 1_800_000_000_000;
function fixture(change = (record) => record, options = {}) {
  const requests = [];
  return {
    requests,
    dataToken,
    metadataToken,
    now: () => at,
    async send(url, init) {
      requests.push({ url, init });
      assert.equal(init.method, "GET");
      assert.equal(init.body, undefined);
      assert.equal(init.redirect, "error");
      const path = new URL(url).pathname.replace("/client/v4/accounts/" + soundsAccount, "");
      if (path.startsWith("/workers/")) {
        assert.equal(init.headers.authorization, "Bearer " + metadataToken);
        if (path.endsWith("/settings"))
          return Response.json({
            success: true,
            result: {
              bindings: [
                {
                  name: "SOUNDS_PRESENTATION",
                  bucket_name: options.wrongBucket ? "foreign" : soundsBucket,
                },
                { name: "SOUNDS_PRESENTATION_KV", namespace_id: soundsNamespace },
                { name: "SOUNDS_ANALYTICS" },
              ],
            },
          });
        assert.equal(path, "/workers/scripts/cove-sounds-publication/schedules");
        return Response.json({
          success: true,
          result: { schedules: [{ cron: options.cron || "11,41 * * * *" }] },
        });
      }
      assert.ok(
        soundsSlugs.some((slug) => path === soundsObjectPath(slug) || path === soundsHotPath(slug)),
      );
      if (!init.headers.authorization)
        return new Response(options.anonymousAllowed ? "unexpected" : null, {
          status: options.anonymousAllowed ? 200 : 403,
        });
      assert.equal(init.headers.authorization, "Bearer " + dataToken);
      if (options.storageStatus) return new Response(null, { status: options.storageStatus });
      if (options.large) return new Response(new Uint8Array(96 * 1024 + 1));
      if (options.invalidUtf8) return new Response(new Uint8Array([0xff]));
      if (options.malformed) return new Response("private-catalog-content-is-not-JSON");
      const slug = soundsSlugs.find((s) => decodeURIComponent(path).endsWith("/" + s + ".json"));
      const record = change({
        schema: "cove.sounds.station.v1",
        territory: "US",
        slug,
        expiresAt: at + 600_000,
        recordings: [
          { id: "recording-1", audioUrl: "/api/fore/soundtracks/recordings/recording-1/audio" },
        ],
        candidateProductIds: [],
      });
      return new Response(
        options.mismatch && path.startsWith("/storage/") ? "{}" : JSON.stringify(record),
      );
    },
  };
}
test("six exact durable/hot pairs and provider anonymous denial require only GET readers", async () => {
  const f = fixture();
  const result = await inspectSoundsStorage(f);
  assert.equal(result.rows.length, 6);
  assert.equal(result.workerDeployments, 0);
  assert.equal(result.storageMutations, 0);
  assert.equal(result.privateStorageAnonymousDenied, true);
  assert.equal(f.requests.length, 16);
  assert.throws(() => soundsObjectPath("../other"));
  assert.throws(() => soundsHotPath("unknown"));
  await assert.rejects(inspectSoundsStorage({ ...f, metadataToken: dataToken }));
});
test("same clock, bounded bytes, metadata identity and authorization are mandatory", async () => {
  for (const options of [
    { wrongBucket: true },
    { cron: "* * * * *" },
    { storageStatus: 403 },
    { storageStatus: 404 },
    { mismatch: true },
    { large: true },
    { invalidUtf8: true },
    { malformed: true },
    { anonymousAllowed: true },
  ]) {
    await assert.rejects(inspectSoundsStorage(fixture(undefined, options)));
  }
  for (const change of [
    (r) => ({ ...r, expiresAt: at }),
    (r) => ({ ...r, expiresAt: at + 90 * 60_000 }),
    (r) => ({ ...r, expiresAt: String(at + 1000) }),
    (r) => ({ ...r, territory: "CA" }),
    (r) => ({ ...r, slug: "foreign" }),
    (r) => ({ ...r, recordings: [] }),
    (r) => ({ ...r, recordings: Array(9).fill(r.recordings[0]) }),
    (r) => ({ ...r, recordings: [null] }),
    (r) => ({ ...r, recordings: [{ id: "x", audioUrl: "https://private.invalid/audio" }] }),
    (r) => ({ ...r, candidateProductIds: Array(13).fill("x") }),
  ])
    await assert.rejects(inspectSoundsStorage(fixture(change)));
});
test("observation has no deployment secret and emergency mutations require exact expiring maintenance", () => {
  const source = readFileSync(".github/workflows/cove-sounds-private-rollout.yml", "utf8");
  const observe = source
    .split("  private-sounds-release:")[1]
    .split("  private-sounds-emergency-disable:")[0];
  assert.doesNotMatch(source, /secrets\.COVE_CF_STAGE_WORKERS_DEPLOY_TOKEN/);
  assert.doesNotMatch(
    observe,
    /secrets\.COVE_CF_PROD_MAINTENANCE_TOKEN|wrangler deploy|secret put|--cleanup/,
  );
  for (const name of [
    "COVE_CF_STAGE_DATA_PLANE_READ_TOKEN",
    "COVE_CF_WORKERS_METADATA_READ_TOKEN",
    "COVE_CF_ACCOUNT_TOKEN_INVENTORY_READ_TOKEN",
  ])
    assert.ok(observe.includes("secrets." + name));
  assert.ok(observe.includes("inputs.disable_private_sounds == false"));
  const emergency = source.split("  private-sounds-emergency-disable:")[1];
  for (const gate of [
    "inputs.disable_private_sounds == true",
    "inputs.confirm_private_sounds == true",
    "inputs.reviewed_main_sha == github.sha",
    "environment: cove-production-release-audit",
    "node scripts/release/verify-temporary-worker-maintenance.mjs sounds-disable",
  ])
    assert.ok(emergency.includes(gate));
});
