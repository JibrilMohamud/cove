// Temporary isolated probe; never deploy this as a customer-facing route.
// One fixed verified generation, no canonical DB/owner, numeric evidence only.
import { readShadowPopular } from "./catalog-shadow-reader.mjs";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const expected = "Bearer " + env.PROBE_TOKEN;
    const actual = request.headers.get("authorization") || "";
    if (
      typeof env.PROBE_TOKEN !== "string" ||
      env.PROBE_TOKEN.length < 64 ||
      actual.length !== expected.length
    )
      return new Response(null, { status: 401 });
    let diff = 0;
    for (let i = 0; i < expected.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
    if (diff) return new Response(null, { status: 401 });
    if (
      request.method !== "GET" ||
      url.pathname !== "/bench" ||
      [...url.searchParams.keys()].some((key) => !["market", "page"].includes(key))
    )
      return new Response(null, { status: 404 });
    const market = url.searchParams.get("market") || "US";
    const page = Number(url.searchParams.get("page") || "1");
    const start = performance.now();
    const result = await readShadowPopular(env.SHADOW, env.GENERATION, market, page, 60);
    const dbMs = performance.now() - start;
    const digest = new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(JSON.stringify(result.results.map((b) => b.productId))),
      ),
    );
    return Response.json(
      {
        count: result.count,
        rows: result.results.length,
        digest: [...digest].map((n) => n.toString(16).padStart(2, "0")).join(""),
        dbMs,
        colo: request.cf?.colo || null,
      },
      {
        headers: { "cache-control": "private, no-store", "server-timing": "shadow_db;dur=" + dbMs },
      },
    );
  },
};
