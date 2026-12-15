import {
  checkedOwnerFirstPaintInput,
  readOwnerFirstPaint,
  type OwnerFirstPaintEnv,
} from "./owner-first-paint";
import { checkedOwnerFirstPaintBootstrap } from "./owner-first-paint-html";
import {
  presentationDigest,
  presentationDigestPattern,
  presentationSchema,
} from "../lib/first-paint-presentation-receipt";

/** A cache validator, never a cached grant. Every invocation executes the
 * original live primary/DO read, including deny-first fences, before deciding
 * if the caller's exact presentation bytes can be reused. */
export async function ownerFirstPaintPresentation(
  env: OwnerFirstPaintEnv,
  raw: unknown,
  began: number,
) {
  const input = raw as Record<string, unknown>;
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).sort().join("|") !== "country|digest|ip|language|nonce" ||
    (input.digest !== null &&
      (typeof input.digest !== "string" || !presentationDigestPattern.test(input.digest)))
  )
    throw Error("presentation_input_invalid");
  const { digest: previous, ...scope } = input;
  const checked = checkedOwnerFirstPaintInput(scope);
  const reply = await readOwnerFirstPaint(env, checked, false);
  const dto = checkedOwnerFirstPaintBootstrap(reply);
  const digest = await presentationDigest(dto);
  const same = previous === digest;
  const response = Response.json(
    {
      schema: presentationSchema,
      nonce: reply.nonce,
      country: reply.country,
      primaryId: reply.primaryId,
      digest,
      same,
      body: same ? null : reply.body,
    },
    {
      headers: {
        "cache-control": "no-store",
        "server-timing":
          reply.timing +
          `, cove_owner_primary;dur=0, cove_owner_handler;dur=${(performance.now() - began).toFixed(1)}`,
      },
    },
  );
  return { response, reply, same };
}
