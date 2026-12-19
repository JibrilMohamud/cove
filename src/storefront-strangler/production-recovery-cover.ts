import { bounded } from "../features/fore/api.server";
import { rightsTerritory } from "./territory-shelf";
import { sha256Hex } from "../features/fore/gutenberg-federation.server";
import type { AuthoritySql } from "./legal-authority-core";
import {
  recoveryFreeRows,
  recoveryJson,
  type RecoveryEnv,
} from "./production-existing-free-recovery";

export const recoveryCoverPath = "/production/existing-free-cover";
const maxCoverBytes = 512 * 1024;
type CoverObject = {
  size: number;
  body: ReadableStream<Uint8Array>;
  customMetadata?: Record<string, string>;
};

/** A private derived object is eligible only for the current, source-hashed
 * EPUB and separately approved cover. Withdrawal remains immediately effective.
 * The original EPUB is never changed or copied to a public R2 bucket. */
export async function recoveryCover(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as { territory?: string; productId?: string } | null;
  if (!input || typeof input.productId !== "string" || typeof input.territory !== "string")
    return recoveryJson({ error: "Invalid cover." }, 400);
  const scope = { territory: input.territory, ids: [input.productId] };
  const row = (await recoveryFreeRows(env, sql, scope))[0];
  if (!row) return recoveryJson({ error: "Edition unavailable." }, 451);
  if (!env.BUCKET || row.readingState !== "stored" || !row.assetHash)
    return recoveryJson({ error: "Cover unavailable." }, 404);
  const key = "derived/epub-covers/" + row.sourceId + "/" + row.assetHash + ".webp";
  const object = (await env.BUCKET.get(key)) as CoverObject | null;
  let metadata = object?.customMetadata;
  if (object && !metadata?.["source-sha256"]) {
    const receipt = await env.BUCKET.get(key + ".json");
    if (!receipt || receipt.size > 4096) return recoveryJson({ error: "Cover unavailable." }, 404);
    try {
      metadata = JSON.parse(
        new TextDecoder().decode(await bounded(new Response(receipt.body), 4096)),
      ) as Record<string, string>;
    } catch {
      return recoveryJson({ error: "Cover unavailable." }, 404);
    }
    if (
      metadata?.territory !== rightsTerritory(input.territory) ||
      !metadata?.["approval-reference"]?.startsWith(
        "https://www.gutenberg.org/policy/collection_development.html; ",
      )
    )
      return recoveryJson({ error: "Cover unavailable." }, 404);
  }
  if (
    !object ||
    object.size < 12 ||
    object.size > maxCoverBytes ||
    metadata?.["source-sha256"] !== row.assetHash ||
    metadata?.["approved-public-cover"] !== "true" ||
    !metadata?.["approval-reference"] ||
    !/^[a-f0-9]{64}$/.test(metadata?.["cover-sha256"] || "")
  )
    return recoveryJson({ error: "Cover unavailable." }, 404);
  const data = await bounded(new Response(object.body), maxCoverBytes);
  if (
    new TextDecoder().decode(data.slice(0, 4)) !== "RIFF" ||
    new TextDecoder().decode(data.slice(8, 12)) !== "WEBP" ||
    (await sha256Hex(data)) !== metadata["cover-sha256"]
  )
    return recoveryJson({ error: "Cover unavailable." }, 404);
  const latest = (await recoveryFreeRows(env, sql, scope))[0];
  if (!latest || latest.assetHash !== row.assetHash || latest.objectKey !== row.objectKey)
    return recoveryJson({ error: "Edition unavailable." }, 451);
  return new Response(data, {
    headers: {
      "content-type": "image/webp",
      "content-length": String(data.byteLength),
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
