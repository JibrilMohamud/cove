import type { OwnerFirstPaintInput } from "../storefront-strangler/owner-first-paint";
export type OwnerFirstPaintPort = {
  fetch?: (request: Request) => Promise<Response>;
  bootstrap(input: OwnerFirstPaintInput): Promise<unknown>;
};
export type OwnerFirstPaintClientEnv = {
  COVE_OWNER_FIRST_PAINT_RPC?: string;
  COVE_OWNER_FIRST_PAINT_TRANSPORT?: string;
  COVE_FIRST_PAINT_OWNER?: OwnerFirstPaintPort;
};
export async function ownerFirstPaintResponse(
  request: Request,
  port: OwnerFirstPaintPort,
  transport: "rpc" | "fetch" = "rpc",
) {
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  const country = request.headers.get("x-cove-client-country") || "";
  const started = performance.now();
  const input = {
    nonce,
    country,
    language: request.headers.get("accept-language") || "",
    ip: request.headers.get("cf-connecting-ip") || "",
  };
  let raw: unknown;
  if (transport === "fetch") {
    if (typeof port.fetch !== "function") throw Error("owner_first_paint_fetch_not_enrolled");
    const response = await port.fetch(
      new Request("https://owner.internal/first-paint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
        signal: request.signal,
      }),
    );
    // Body completion belongs to this invocation. No response, stream,
    // pending read or RPC capability is retained for a subsequent visitor.
    const body = await response.text();
    if (body.length > 1_060_000) throw Error("owner_first_paint_receipt_denied");
    if (!response.ok) throwOwnerFailure(body);
    raw = JSON.parse(body);
  } else raw = await port.bootstrap(input);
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

/** Stream the already rendered, validated owner response. A fresh nonce binds
 * scope to this invocation; the owner caps and constructs the complete body
 * before returning headers. No pending I/O or HTML is retained across calls. */
export async function ownerFirstPaintHtmlResponse(request: Request, port: OwnerFirstPaintPort) {
  if (typeof port.fetch !== "function") throw Error("owner_first_paint_fetch_not_enrolled");
  const nonce = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((x) => x.toString(16).padStart(2, "0"))
    .join("");
  const country = request.headers.get("x-cove-client-country") || "";
  const began = performance.now();
  const response = await port.fetch(
    new Request("https://owner.internal/first-paint/html", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        nonce,
        country,
        language: request.headers.get("accept-language") || "",
        ip: request.headers.get("cf-connecting-ip") || "",
      }),
      signal: request.signal,
    }),
  );
  const headersMs = performance.now() - began;
  if (!response.ok) {
    const body = await response.text();
    if (body.length > 4096) throw Error("owner_first_paint_receipt_denied");
    throwOwnerFailure(body);
  }
  const bytes = Number(response.headers.get("content-length"));
  if (
    response.status !== 200 ||
    response.headers.get("x-cove-owner-schema") !== "cove.owner-first-paint-html.v1" ||
    response.headers.get("x-cove-owner-nonce") !== nonce ||
    response.headers.get("x-cove-owner-country") !== country ||
    response.headers.get("x-cove-owner-primary") !== "4bd657ac-8789-403e-a28c-93aba8d0a989" ||
    response.headers.get("content-type") !== "text/html; charset=utf-8" ||
    response.headers.get("cache-control") !== "no-store" ||
    !Number.isInteger(bytes) ||
    bytes < 1 ||
    bytes > 1_048_576
  ) {
    await response.body?.cancel();
    throw Error("owner_first_paint_receipt_denied");
  }
  return { response, trace: nonce, headersMs };
}

function throwOwnerFailure(body: string): never {
  const failure = JSON.parse(body) as { schema?: unknown; failure?: unknown };
  const allowed = new Set([
    "rate-limited",
    "limiter-unavailable",
    "d1-resource-window",
    "d1-queue-full",
    "d1-queue-wait",
    "service-overloaded",
    "transient-service",
    "database",
    "unclassified",
  ]);
  if (
    failure.schema !== "cove.owner-first-paint-error.v1" ||
    typeof failure.failure !== "string" ||
    !allowed.has(failure.failure)
  )
    throw Error("owner_first_paint_receipt_denied");
  throw Error("owner_first_paint:" + failure.failure);
}
