import {
  authorizedPreview,
  previewHost,
  upstreamHost,
  previewResponse,
} from "./commerce-preview-access.mjs";
// No production data bindings, no checkout credential, and no open proxy.
export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.hostname !== previewHost || url.protocol !== "https:")
      return previewResponse("Not found", 404);
    if (!(await authorizedPreview(request))) return previewResponse("Unauthorized", 401);
    const origin = request.headers.get("origin");
    if (origin && origin !== "https://" + previewHost)
      return previewResponse("Forbidden origin", 403);
    const headers = new Headers(request.headers);
    for (const name of [
      "host",
      "authorization",
      "cf-access-authenticated-user-email",
      "cf-access-client-id",
      "cf-access-client-secret",
    ])
      headers.delete(name);
    const cookies = (headers.get("cookie") || "")
      .split(";")
      .map((x) => x.trim())
      .filter((x) => x && !/^CF_Authorization=/i.test(x));
    if (cookies.length) headers.set("cookie", cookies.join("; "));
    else headers.delete("cookie");
    const upstream = new URL(url);
    upstream.hostname = upstreamHost;
    try {
      const result = await fetch(
        new Request(upstream, {
          method: request.method,
          headers,
          body: ["GET", "HEAD"].includes(request.method) ? undefined : request.body,
          redirect: "manual",
        }),
      );
      if (!result.headers.has("x-cove-qa-ingress-instance"))
        return previewResponse("The private checkout session is not active.", 503);
      const output = new Headers(result.headers);
      const location = output.get("location");
      if (location) {
        const target = new URL(location, upstream);
        if (target.hostname === upstreamHost) {
          target.hostname = previewHost;
          output.set("location", target.toString());
        }
      }
      // Force all application session cookies to this preview host. Never share with production.
      const setCookies = result.headers.getSetCookie();
      output.delete("set-cookie");
      for (const value of setCookies)
        output.append("set-cookie", value.replace(/;\s*Domain\s*=\s*[^;]*/gi, ""));
      output.set("cache-control", "no-store, max-age=0");
      output.set("x-robots-tag", "noindex, nofollow, noarchive");
      return new Response(result.body, {
        status: result.status,
        statusText: result.statusText,
        headers: output,
      });
    } catch {
      return previewResponse("The private checkout session is not active.", 503);
    }
  },
};
