import type { StorefrontBootstrap } from "./storefront-bootstrap";

/**
 * The catalogue query a bookstore listing asks for on its first page, shared
 * by the page itself and by the server that renders its first shelf, so the
 * server's shelf is used only when it is exactly the one the page would load.
 */

/** Filters and orderings each listing address implies. */
export function storePathPreset(path: string) {
  const out: Record<string, string | boolean> = {};
  if (path.startsWith("/ebooks/")) out.taxonomy = decodeURIComponent(path.slice("/ebooks/".length));
  if (path === "/deals") out.deals = true;
  if (path === "/new-releases") {
    out.newRelease = true;
    out.sort = "released";
  }
  if (path === "/preorders") {
    out.preorder = true;
    out.sort = "coming_soon";
  }
  if (path === "/bestsellers") out.sort = "bestselling";
  if (path === "/trending") out.sort = "trending";
  if (path === "/most-read") out.sort = "most_read";
  if (path === "/most-wishlisted") out.sort = "most_wishlisted";
  if (path === "/new-and-noteworthy") out.sort = "noteworthy";
  if (path === "/top-rated") out.sort = "top_rated";
  return out;
}

/** Listings whose first shelf the server renders (besides categories). */
export const serverShelfListings = [
  "/bestsellers",
  "/deals",
  "/new-releases",
  "/preorders",
  "/top-rated",
  "/trending",
  "/most-read",
  "/most-wishlisted",
  "/new-and-noteworthy",
  "/search",
] as const;

const PRESET_KEYS = new Set(["taxonomy", "sort", "deals", "preorder", "newRelease"]);

/**
 * The first page's catalogue query, in the order the page builds it, or null
 * when the page or address asks for something richer (left to the browser).
 * Only a search term may come from the address.
 */
export function firstPageCatalogQuery(
  landingPath: string,
  cmsQuery: Record<string, unknown>,
  search: URLSearchParams,
  currency: string,
): string | null {
  if (Object.keys(cmsQuery).some((key) => !PRESET_KEYS.has(key))) return null;
  if ([...search.keys()].some((key) => key !== "q")) return null;
  const preset = storePathPreset(landingPath);
  const value = (key: string) => cmsQuery[key] ?? preset[key];
  const q = search.get("q") || "";
  const params = new URLSearchParams({
    search: q,
    sort: String(value("sort") || (q ? "relevance" : "popular")),
    page: "1",
    currency,
  });
  const taxonomy = value("taxonomy");
  const path = Array.isArray(taxonomy) ? String(taxonomy[0] || "") : String(taxonomy || "");
  if (path) params.set("taxonomy", path);
  if (value("deals") === true) params.set("deals", "true");
  if (value("preorder") === true) params.set("preorder", "true");
  if (value("newRelease") === true) params.set("newRelease", "true");
  return params.toString();
}

/** A listing's server first page; the editorial page is absent for listings without one. */
export type StoreInitial = Omit<StorefrontBootstrap, "page"> &
  Partial<Pick<StorefrontBootstrap, "page">>;
