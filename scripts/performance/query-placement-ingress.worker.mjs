// Temporary diagnostic endpoint. Route discovery never calls any private
// service. Timed requests can use only an exact, admitted ingress.
const colos = ["ORD", "IAD", "DFW", "LAX"];
const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const colo = request.cf?.colo ?? null;
    const country = request.cf?.country ?? null;
    const expires = Number(env.EXPIRES);
    const expected =
      url.pathname === "/compare"
        ? "ANY"
        : /^\/compare\/(ORD|IAD|DFW|LAX)$/.exec(url.pathname)?.[1];
    if (request.method !== "GET" || url.search || (!expected && url.pathname !== "/route"))
      return reply({ error: "not-found" }, 404);
    if (
      !Number.isFinite(expires) ||
      expires <= Date.now() ||
      expires > Date.now() + 4 * 60 * 60 * 1000
    )
      return reply({ error: "expired" }, 410);
    if (country !== "US") return reply({ error: "country" }, 404);
    if (!/^[a-f0-9]{40}$/.test(env.REVISION || "")) return reply({ error: "configuration" }, 503);
    if (url.pathname === "/route") {
      if (!(await env.LIMITER.limit({ key: "route" })).success)
        return reply({ error: "rate-limit" }, 429);
      return reply({
        schema: "cove.query-placement-route.v4",
        colo,
        country,
        revision: env.REVISION,
        upstreamRequests: 0,
      });
    }
    if (!colos.includes(colo) || (expected !== "ANY" && colo !== expected))
      return reply(
        {
          schema: "cove.query-placement-rejected.v4",
          colo,
          country,
          expected,
          revision: env.REVISION,
          upstreamRequests: 0,
        },
        409,
      );
    // Charge five units for 36 calls, preserving the eight-call unit ceiling.
    if (!(await env.LIMITER.limit({ key: "campaign", delta: 5 })).success)
      return reply(
        {
          schema: "cove.query-placement-rate-limited.v4",
          colo,
          country,
          expected,
          revision: env.REVISION,
          upstreamRequests: 0,
        },
        429,
      );
    const rows = [];
    for (let i = 0; i < 12; i++) {
      const pair = {};
      const modes = ["edge", "smart", "regional"];
      const order = [...modes.slice(i % 3), ...modes.slice(0, i % 3)];
      for (const mode of i % 2 ? order.reverse() : order) {
        const started = performance.now();
        const response = await env[mode].fetch("https://catalog.internal/measure");
        if (!response.ok) throw Error("placement arm failed");
        const result = await response.json();
        pair[mode] = {
          ...result,
          ms: performance.now() - started,
          placement: response.headers.get("cf-placement"),
        };
      }
      if (pair.edge.digest !== pair.smart.digest || pair.edge.digest !== pair.regional.digest)
        throw Error("catalog divergence");
      rows.push(pair);
    }
    return reply({
      schema: "cove.query-placement.v4",
      colo,
      country,
      revision: env.REVISION,
      receipt: crypto.randomUUID(),
      rows,
    });
  },
};
