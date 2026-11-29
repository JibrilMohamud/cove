import { WorkerEntrypoint } from "cloudflare:workers";
import { readOwnerFirstPaint, type OwnerFirstPaintEnv } from "./owner-first-paint";

/** Closed anonymous intent only. No public ingress, SQL or binding handles. */
export class CoveStorefrontReadEntrypoint extends WorkerEntrypoint<OwnerFirstPaintEnv> {
  async fetch() {
    return new Response(null, { status: 404, headers: { "cache-control": "no-store" } });
  }
  async bootstrap(input: unknown) {
    return readOwnerFirstPaint(this.env, input);
  }
}
