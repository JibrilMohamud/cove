import { isolateWorkerCountry } from "./cloudflare-country.server";
import { maybeNativeThinFirstPaint } from "./native-thin-first-paint.server";
import { applySecurityHeaders } from "./security-headers";
import { verifyFastCountryClaim } from "./fast-storefront-relay.server";

/** Root-only route. Existing Vercel routes remain the origin fallback.
 * No D1, storage, authentication secret or privileged command binding. */
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof maybeNativeThinFirstPaint>[1] & {
      COVE_OWNER_CANDIDATE_VERSION?: string;
      COVE_NATIVE_PRODUCTION_RELAY_KEY?: string;
    },
  ): Promise<Response> {
    const candidate =
      new URL(request.url).hostname === "cove-storefront-production.cove-jibrilmohamud.workers.dev";
    // The DNS-only Vercel ingress remains the trusted source of visitor country.
    // Never use the Cloudflare country of a Vercel-to-Worker relay as the visitor.
    const signed = candidate && request.headers.has("x-cove-fast-mac");
    const claim = signed
      ? await verifyFastCountryClaim(request.headers, env.COVE_NATIVE_PRODUCTION_RELAY_KEY || "")
      : null;
    if (
      signed &&
      (!claim ||
        request.method !== "GET" ||
        new URL(request.url).pathname !== "/" ||
        new URL(request.url).search ||
        request.headers.has("cookie") ||
        request.headers.has("authorization"))
    )
      return new Response(null, { status: 401, headers: { "cache-control": "no-store" } });
    const safe = claim
      ? new Request(request.url, {
          headers: {
            "x-cove-client-country": claim.country,
            "cf-connecting-ip": claim.ip,
            "accept-language": request.headers.get("accept-language") || "",
          },
        })
      : isolateWorkerCountry(request);
    if (!safe)
      return candidate ? new Response("Country unavailable", { status: 503 }) : fetch(request);
    const version = env.COVE_OWNER_CANDIDATE_VERSION;
    const port = env.COVE_FIRST_PAINT_OWNER;
    const runtime =
      candidate && !signed && /^[a-f0-9-]{36}$/.test(version || "") && port?.fetch
        ? {
            ...env,
            COVE_FIRST_PAINT_OWNER: {
              ...port,
              bootstrap: port.bootstrap,
              fetch(upstream: Request) {
                const headers = new Headers(upstream.headers);
                headers.set(
                  "Cloudflare-Workers-Version-Overrides",
                  `cove-legal-authority-production="${version}"`,
                );
                return port.fetch!(new Request(upstream, { headers }));
              },
            },
          }
        : env;
    try {
      const response = await maybeNativeThinFirstPaint(safe, runtime);
      if (candidate && !response)
        return Response.json(
          {
            error: "Candidate request is not anonymous",
            headers: [
              "authorization",
              "cookie",
              "oai-authenticated-user-id",
              "oai-authenticated-user-email",
              "x-fore-authenticated-user-id",
            ].filter((name) => safe.headers.has(name)),
          },
          { status: 400, headers: { "cache-control": "no-store" } },
        );
      if (response?.ok) {
        if (claim) response.headers.set("x-cove-native-relay", claim.nonce);
        return applySecurityHeaders(request, response, env);
      }
      if (candidate && response) return response;
      await response?.body?.cancel();
    } catch {
      /* A failed candidate never replaces the established origin. */
    }
    if (candidate) return new Response("Candidate unavailable", { status: 503 });
    return fetch(request);
  },
};
