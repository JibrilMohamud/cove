import { renderEdgeFirstPaint } from "../../../src/lib/edge-first-paint-render.ts";
const { html, shelf, generation } = COVE_FIXTURE;
let requests = 0;
const deny = (status) => new Response(null, { status, headers: { "cache-control": "no-store" } });
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const [, key, arm, ...extra] = url.pathname.split("/");
    if (
      request.method !== "GET" ||
      url.search ||
      extra.length ||
      !env.KEY ||
      key !== env.KEY ||
      !["static", "prepared", "authority", "full"].includes(arm) ||
      request.headers.has("cookie") ||
      request.headers.has("authorization") ||
      !(Date.now() < Number(env.EXPIRES)) ||
      !env.VERSION?.id
    )
      return deny(404);
    const count = requests++;
    const strict = arm === "authority" || arm === "full";
    let elapsed = 0,
      sql = 0,
      reads = 0;
    try {
      if (strict) {
        const start = performance.now();
        const r = await env.QA.withSession("first-primary")
          .prepare("SELECT generation, allowed FROM shelf WHERE market = ?")
          .bind("US")
          .all();
        elapsed = performance.now() - start;
        if (
          !r.success ||
          r.meta?.served_by_primary !== true ||
          r.results?.length !== 1 ||
          r.results[0].generation !== generation
        )
          return deny(503);
        if (r.results[0].allowed === 0)
          return new Response(null, {
            status: 503,
            headers: {
              "cache-control": "no-store",
              "x-cove-suppressed": env.VERSION.id + "," + arm,
            },
          });
        if (r.results[0].allowed !== 1) return deny(503);
        sql = r.meta.timings?.sql_duration_ms ?? r.meta.duration;
        reads = r.meta.rows_read;
        if (!Number.isFinite(sql) || sql < 0 || !(reads >= 1) || r.meta.rows_written !== 0)
          return deny(503);
      }
      const body =
        arm === "prepared" || arm === "full"
          ? renderEdgeFirstPaint({ ...shelf, at: Date.now() }, "US")
          : html;
      if (body !== html) return deny(502);
      return new Response(body, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "private, no-store, no-transform",
          "x-robots-tag": "noindex, nofollow",
          "content-security-policy":
            "default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'",
          "x-cove-proof": [
            env.VERSION.id,
            arm,
            count,
            Number(strict),
            elapsed,
            sql,
            reads,
            env.DIGEST,
          ].join(","),
        },
      });
    } catch {
      return deny(503);
    }
  },
};
