import { visibleServerBookCount } from "../check-production-storefront-performance.mjs";

/**
 * Return one known, privacy-safe failure category. Never return source HTML,
 * response headers, location, tokens, client addresses or error messages.
 * This is a diagnostic companion, NOT a replacement for validateHtml().
 */
export function capacityHtmlFailureKind(status, contentType, html) {
  if (status !== 200) return "unexpected-http-status";
  if (!contentType.toLowerCase().includes("text/html")) return "unexpected-media-type";
  if (html.length > 4_000_000) return "html-safety-limit";
  if (visibleServerBookCount(html) < 1) return "missing-ssr-book-cards";
  return null;
}

/** Exact fixed diagnostic categories from fail-closed SSR; no raw headers. */
export function safeCapacityFailureTiming(headers) {
  const known = new Set([
    "cove_ssr_empty",
    "cove_ssr_primary_d1_overload",
    "cove_ssr_primary_throttled",
    "cove_ssr_primary_limiter_unavailable",
    "cove_ssr_primary_upstream_error",
    "cove_ssr_primary_timeout",
    "cove_ssr_primary_transport_or_invalid",
    "cove_ssr_primary_invalid_bootstrap",
    "cove_ssr_read_limit",
    "cove_ssr_read_context",
    "cove_ssr_read_catalog",
    "cove_ssr_read_page",
    "cove_ssr_read_service_overloaded",
    "cove_ssr_read_d1_resource_window",
    "cove_ssr_read_d1_queue_full",
    "cove_ssr_read_d1_queue_wait",
    "cove_ssr_read_transient_service",
    "cove_ssr_read_database",
    "cove_ssr_read_unclassified",
    "cove_ssr_deadline",
  ]);
  return [
    ...new Set(
      (headers.get("server-timing") || "").split(",").flatMap((part) => {
        const m = /^([a-z_]+);dur=0(?:\.0)?$/.exec(part.trim());
        return m && known.has(m[1]) ? [m[1]] : [];
      }),
    ),
  ].slice(0, 12);
}
