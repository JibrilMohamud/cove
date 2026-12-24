import { bounded } from "../features/fore/api.server";
import { rightsTerritory } from "./territory-shelf";
import { sha256Hex } from "../features/fore/gutenberg-federation.server";
import { baselineClock } from "./current-legal-owner-baseline";
import { marketIsWithdrawn } from "./market-authority-core";
import type { AuthoritySql } from "./legal-authority-core";
import {
  recoveryFreeRows,
  recoveryJson,
  type RecoveryEnv,
} from "./production-existing-free-recovery";

export const recoveryCoverPath = "/production/existing-free-cover";
export const recoveryCoverEligibilityPath = "/production/public-cover-eligibility";
const maxEligibilityIds = 300;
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

/** An opaque token that changes whenever the owner's epoch or withdrawal
 * sequence advances or the base market is withdrawn. */
async function coverRightsClock(sql: AuthoritySql) {
  const clock = baselineClock(sql);
  const marker = `${clock.ownerEpoch}:${clock.withdrawalSequence}:${marketIsWithdrawn(sql, "US") ? 1 : 0}`;
  return (await sha256Hex(new TextEncoder().encode(marker))).slice(0, 24);
}

/**
 * Which approved covers may be on the public cover CDN now: titles currently
 * servable in the base US territory from their stored EPUB, under the same
 * rights query and durable vetoes as recoveryCover (the CDN copy is derived
 * from exactly that cover). The returned rights clock lets the publisher see
 * any withdrawal and re-check everything it has published. A withdrawal
 * during this read fails it rather than answering from a stale view.
 */
export async function recoveryCoverEligibility(env: RecoveryEnv, sql: AuthoritySql, raw: unknown) {
  const input = raw as { ids?: unknown } | null;
  const ids = Array.isArray(input?.ids) ? input.ids : null;
  if (
    !ids ||
    ids.length > maxEligibilityIds ||
    ids.some((id) => typeof id !== "string" || !/^[1-9][0-9]{0,9}$/.test(id))
  )
    return recoveryJson({ error: "Invalid cover scope." }, 400);
  const clock = await coverRightsClock(sql);
  const unique = [...new Set(ids as string[])];
  const covers: Record<string, string> = {};
  for (let i = 0; i < unique.length; i += 60) {
    const rows = await recoveryFreeRows(env, sql, {
      territory: "US",
      ids: unique.slice(i, i + 60).map((id) => "prd_gutenberg_" + id),
    });
    for (const row of rows)
      if (
        row.readingState === "stored" &&
        typeof row.sourceId === "string" &&
        /^[a-f0-9]{64}$/.test(row.assetHash || "")
      )
        covers[row.sourceId] = row.assetHash as string;
  }
  if ((await coverRightsClock(sql)) !== clock)
    return recoveryJson({ error: "Rights changed during the read. Please retry." }, 503);
  return recoveryJson({ clock, covers });
}
