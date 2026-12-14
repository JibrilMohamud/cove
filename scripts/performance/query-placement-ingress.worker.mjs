// Temporary diagnostic endpoint with two private service bindings. It cannot
// accept SQL, URLs, user identifiers, query text or request counts.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const colo = request.cf?.colo;
    const expires = Number(env.EXPIRES);
    if (
      !Number.isFinite(expires) ||
      expires <= Date.now() ||
      expires > Date.now() + 4 * 60 * 60 * 1000 ||
      request.method !== "GET" ||
      url.search ||
      url.pathname !== "/compare" ||
      request.cf?.country !== "US" ||
      !["ORD", "IAD", "DFW", "LAX"].includes(colo)
    )
      return new Response(null, { status: 404 });
    if (!(await env.LIMITER.limit({ key: "campaign" })).success)
      return new Response(null, { status: 429 });
    const rows = [];
    for (let i = 0; i < 4; i++) {
      const pair = {};
      for (const mode of i % 2 ? ["smart", "edge"] : ["edge", "smart"]) {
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
      if (pair.edge.digest !== pair.smart.digest) throw Error("catalog divergence");
      rows.push(pair);
    }
    return Response.json(
      { colo, rows, revision: env.REVISION },
      { headers: { "cache-control": "no-store" } },
    );
  },
};
