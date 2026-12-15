import { edgeBibliographyPages, type EdgeBibliographyPage } from "./edge-bibliography-data";

type Env = {
  COVE_EDGE_BIBLIOGRAPHY_ENABLED?: string;
  COVE_STOREFRONT_READ_LIMITER?: { limit(input: { key: string }): Promise<{ success: boolean }> };
};

/** This is an independent bibliographic publication, never a live catalog or
 * authorization receipt. No provider, database, service or asset fetch occurs.
 * A caller without a reviewed exact market/locale publication stays on the
 * original live owner path; no empty shell or stale offer is substituted. */
export async function edgeBibliographicFirstPaint(
  request: Request,
  env: Env,
  country: string,
  ip: string,
  pages: Readonly<Record<string, EdgeBibliographyPage>> = edgeBibliographyPages,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (
    env.COVE_EDGE_BIBLIOGRAPHY_ENABLED !== "1" ||
    request.method !== "GET" ||
    url.pathname !== "/" ||
    url.search ||
    !["US", "AU"].includes(country) ||
    !/^[a-fA-F0-9:.]{3,45}$/.test(ip) ||
    [
      "authorization",
      "cookie",
      "oai-authenticated-user-id",
      "oai-authenticated-user-email",
      "x-fore-authenticated-user-id",
    ].some((h) => request.headers.has(h))
  )
    return null;
  const page = pages[country];
  const locale = country === "US" ? "en-US" : "en-AU";
  if (
    !page ||
    page.country !== country ||
    page.locale !== locale ||
    !/^[a-f0-9]{64}$/.test(page.publication) ||
    !page.html
  )
    return null;
  // Preserve explicit language preferences, not just a substring match.
  const language = (request.headers.get("accept-language") || "")
    .split(",")[0]
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (language && language !== "en" && language !== locale.toLowerCase()) return null;
  const limiter = env.COVE_STOREFRONT_READ_LIMITER;
  if (!limiter || typeof limiter.limit !== "function") return null;
  const began = performance.now();
  let verdict: { success: boolean };
  try {
    verdict = await limiter.limit({ key: `search:catalog:ip:${ip}` });
  } catch {
    return new Response("Storefront temporarily unavailable", {
      status: 503,
      headers: { "cache-control": "no-store" },
    });
  }
  if (verdict?.success !== true)
    return new Response("Too many requests", {
      status: 429,
      headers: { "cache-control": "no-store" },
    });
  const trace = crypto.randomUUID().replaceAll("-", "");
  const elapsed = (performance.now() - began).toFixed(1);
  console.info(
    JSON.stringify({
      event: "edge_bibliography_first_paint",
      trace,
      publication: page.publication,
      country,
      clockMs: Number(elapsed),
    }),
  );
  return new Response(page.html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "private, no-store",
      "x-cove-performance-trace": trace,
      "x-cove-edge-publication": page.publication,
      "server-timing": `cove_edge_bibliography;dur=0, cove_native_thin;dur=0, cove_total;dur=${elapsed}`,
    },
  });
}
