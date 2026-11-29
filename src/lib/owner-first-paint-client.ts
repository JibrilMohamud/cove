import type { OwnerFirstPaintInput } from "../storefront-strangler/owner-first-paint";
export type OwnerFirstPaintPort = { bootstrap(input: OwnerFirstPaintInput): Promise<unknown> };
export type OwnerFirstPaintClientEnv = {
  COVE_OWNER_FIRST_PAINT_RPC?: string;
  COVE_FIRST_PAINT_OWNER?: OwnerFirstPaintPort;
};
export async function ownerFirstPaintResponse(request: Request, port: OwnerFirstPaintPort) {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  const country = request.headers.get("x-cove-client-country") || "";
  const started = performance.now();
  const raw = await port.bootstrap({
    nonce,
    country,
    language: request.headers.get("accept-language") || "",
    ip: request.headers.get("cf-connecting-ip") || "",
  });
  const reply = raw as {
    schema?: unknown;
    nonce?: unknown;
    country?: unknown;
    primaryId?: unknown;
    body?: unknown;
    timing?: unknown;
  };
  if (
    !reply ||
    reply.schema !== "cove.owner-first-paint.v1" ||
    reply.nonce !== nonce ||
    reply.country !== country ||
    reply.primaryId !== "4bd657ac-8789-403e-a28c-93aba8d0a989" ||
    typeof reply.body !== "string" ||
    new TextEncoder().encode(reply.body).byteLength > 1_048_576 ||
    typeof reply.timing !== "string" ||
    reply.timing.length > 4096
  )
    throw Error("owner_first_paint_receipt_denied");
  // The existing outer bootstrap validator independently checks its country,
  // currency, DTO and books before SSR can emit a successful storefront.
  return new Response(reply.body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "server-timing":
        reply.timing +
        `, cove_owner_primary;dur=0, cove_catalog_rpc;dur=${(performance.now() - started).toFixed(1)}`,
    },
  });
}
