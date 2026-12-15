import { WorkerEntrypoint } from "cloudflare:workers";
import { readOwnerFirstPaint, type OwnerFirstPaintEnv } from "./owner-first-paint";
import { ownerFirstPaintHtml } from "./owner-first-paint-html";
import { ownerFirstPaintPresentation } from "./owner-first-paint-presentation";
import { presentationPath } from "../lib/first-paint-presentation-receipt";
import { bootstrapFailureKind } from "./failure";

/** Named private binding only. The owner's default ingress never dispatches here. */
export class CoveStorefrontReadEntrypoint extends WorkerEntrypoint<OwnerFirstPaintEnv> {
  async fetch(request: Request) {
    const entered = performance.now();
    const html = request.url === "https://owner.internal/first-paint/html";
    const presentation = request.url === presentationPath;
    if (
      (!html && !presentation && request.url !== "https://owner.internal/first-paint") ||
      request.method !== "POST"
    )
      return new Response(null, { status: 404 });
    if (
      request.headers.get("content-type") !== "application/json" ||
      Number(request.headers.get("content-length") || 0) > 4096
    )
      return new Response(null, { status: 400 });
    try {
      if (
        !["fetch-v1", "fetch-v2"].includes(
          this.env.COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT || "",
        ) ||
        ((html || presentation) &&
          this.env.COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT !== "fetch-v2")
      )
        throw Error("owner_first_paint_fetch_not_enrolled");
      const body = await request.text();
      if (body.length > 4096) return new Response(null, { status: 400 });
      if (presentation) {
        const result = await ownerFirstPaintPresentation(this.env, JSON.parse(body), entered);
        console.info(
          JSON.stringify({
            event: "owner_first_paint_presentation_complete",
            trace: result.reply.nonce,
            same: result.same,
            clockMs: performance.now() - entered,
            ...result.reply.metrics,
          }),
        );
        return result.response;
      }
      const reply = await readOwnerFirstPaint(this.env, JSON.parse(body), !html);
      const response = html
        ? ownerFirstPaintHtml(reply, entered)
        : Response.json(reply, { headers: { "cache-control": "no-store" } });
      if (html) response.headers.set("x-cove-owner-read-mode", "split-ui-v1");
      console.info(
        JSON.stringify({
          event: "owner_first_paint_complete",
          trace: reply.nonce,
          clockMs: performance.now() - entered,
          ...reply.metrics,
        }),
      );
      return response;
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
