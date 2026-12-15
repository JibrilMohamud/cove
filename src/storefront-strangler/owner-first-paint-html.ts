import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";
import { verifiedFirstPageShelf } from "../features/fore/bookstore-first-paint";
import { renderStranglerStorefront } from "./render";
import { OWNER_FIRST_PAINT_PRIMARY } from "./owner-first-paint";

/** Same DTO/territory validation, now next to the native authority and renderer.
 * No first-paint HTML is constructed until the entire primary read succeeds. */
export function checkedOwnerFirstPaintBootstrap(reply: { country: string; body: string }) {
  const value = JSON.parse(reply.body) as StorefrontBootstrap;
  if (
    !value?.context ||
    !/^[A-Z]{3}$/.test(value.context.currency || "") ||
    !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.context.locale || "") ||
    !Array.isArray(value.context.availableMarkets) ||
    !value.page ||
    typeof value.page !== "object"
  )
    throw Error("owner_first_paint_invalid_bootstrap");
  verifiedFirstPageShelf(value, {
    country: reply.country,
    currency: value.context.currency,
    locale: value.context.locale,
    query: new URLSearchParams({
      search: "",
      sort: "popular",
      page: "1",
      currency: value.context.currency,
    }).toString(),
  });
  return value;
}

export function ownerFirstPaintHtml(
  reply: { nonce: string; country: string; body: string; timing: string },
  handlerStarted: number,
) {
  const value = checkedOwnerFirstPaintBootstrap(reply);
  const html = renderStranglerStorefront(value, "https://www.covereads.com", true);
  const bytes = new TextEncoder().encode(html);
  if (bytes.length > 1_048_576) throw Error("owner_first_paint_html_oversized");
  return new Response(bytes, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-length": String(bytes.length),
      "cache-control": "no-store",
      "x-cove-owner-schema": "cove.owner-first-paint-html.v1",
      "x-cove-owner-nonce": reply.nonce,
      "x-cove-owner-country": reply.country,
      "x-cove-owner-primary": OWNER_FIRST_PAINT_PRIMARY,
      "server-timing":
        reply.timing +
        `, cove_owner_primary;dur=0, cove_owner_handler;dur=${(performance.now() - handlerStarted).toFixed(1)}`,
    },
  });
}
