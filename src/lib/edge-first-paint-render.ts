import { renderStranglerStorefront } from "../storefront-strangler/render";
import { verifiedFirstPageShelf } from "../features/fore/bookstore-first-paint";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";

export function renderEdgeFirstPaint(value: StorefrontBootstrap, country: string) {
  if (
    !value?.context ||
    !/^[A-Z]{3}$/.test(value.context.currency || "") ||
    !/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/.test(value.context.locale || "") ||
    !Array.isArray(value.context.availableMarkets) ||
    value.page?.path !== "/" ||
    value.page.pageType !== "home"
  )
    throw Error("edge_first_paint_invalid_context");
  verifiedFirstPageShelf(value, {
    country,
    currency: value.context.currency,
    locale: value.context.locale,
    query: new URLSearchParams({
      search: "",
      sort: "popular",
      page: "1",
      currency: value.context.currency,
    }).toString(),
  });
  return renderStranglerStorefront(value, "https://www.covereads.com", true);
}
