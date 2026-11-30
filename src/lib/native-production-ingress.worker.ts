import { isolateWorkerCountry } from "./cloudflare-country.server";
import { maybeNativeThinFirstPaint } from "./native-thin-first-paint.server";
import { applySecurityHeaders } from "./security-headers";

/** Root-only route. Existing Vercel routes remain the origin fallback.
 * No D1, storage, authentication secret or privileged command binding. */
export default {
  async fetch(
    request: Request,
    env: Parameters<typeof maybeNativeThinFirstPaint>[1] & {
      COVE_OWNER_CANDIDATE_VERSION?: string;
    },
  ): Promise<Response> {
    const candidate =
      new URL(request.url).hostname === "cove-storefront-production.cove-jibrilmohamud.workers.dev";
    const safe = isolateWorkerCountry(request);
    if (!safe)
      return candidate ? new Response("Country unavailable", { status: 503 }) : fetch(request);
    const version = env.COVE_OWNER_CANDIDATE_VERSION;
    const port = env.COVE_FIRST_PAINT_OWNER;
    const runtime =
      candidate && /^[a-f0-9-]{36}$/.test(version || "") && port?.fetch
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
      if (response?.ok) return applySecurityHeaders(request, response, env);
      if (candidate && response) return response;
      await response?.body?.cancel();
    } catch {
      /* A failed candidate never replaces the established origin. */
    }
    if (candidate) return new Response("Candidate unavailable", { status: 503 });
    return fetch(request);
  },
};
