import { WorkerEntrypoint } from "cloudflare:workers";
import { readOwnerFirstPaint, type OwnerFirstPaintEnv } from "./owner-first-paint";
import { bootstrapFailureKind } from "./failure";

/** Named private binding only. The owner's default ingress never dispatches here. */
export class CoveStorefrontReadEntrypoint extends WorkerEntrypoint<OwnerFirstPaintEnv> {
  async fetch(request: Request) {
    if (request.url !== "https://owner.internal/first-paint" || request.method !== "POST")
      return new Response(null, { status: 404 });
    if (
      request.headers.get("content-type") !== "application/json" ||
      Number(request.headers.get("content-length") || 0) > 4096
    )
      return new Response(null, { status: 400 });
    try {
      if (this.env.COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT !== "fetch-v1")
        throw Error("owner_first_paint_fetch_not_enrolled");
      const body = await request.text();
      if (body.length > 4096) return new Response(null, { status: 400 });
      const reply = await readOwnerFirstPaint(this.env, JSON.parse(body));
      return Response.json(reply, { headers: { "cache-control": "no-store" } });
    } catch (error) {
      // Only a closed vocabulary crosses the service boundary. No provider
      // text, SQL, caller input, token or raw exception is serialized/logged.
      const kind = bootstrapFailureKind(error);
      const failure = new Set([
        "rate-limited",
        "limiter-unavailable",
        "d1-resource-window",
        "d1-queue-full",
        "d1-queue-wait",
        "service-overloaded",
        "transient-service",
        "database",
      ]).has(kind)
        ? kind
        : "unclassified";
      return Response.json(
        { schema: "cove.owner-first-paint-error.v1", failure },
        {
          status: failure === "rate-limited" ? 429 : 503,
          headers: { "cache-control": "no-store" },
        },
      );
    }
  }
  // Rolling compatibility only. New SSR uses a normal fetch invocation and
  // awaits its complete body, without a long-lived JavaScript RPC session.
  async bootstrap(input: unknown) {
    return readOwnerFirstPaint(this.env, input);
  }
}
