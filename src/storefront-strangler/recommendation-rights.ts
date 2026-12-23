/**
 * Recommendations in production: every book a rail returns must pass the
 * same fresh per-territory rights check as opening that book. Books the
 * owner does not confirm for the reader's storefront are dropped, never
 * shown with stale availability. Nothing here grants rights or assets.
 */
import type { CatalogBook } from "../features/fore/client";

export type RightsRow = { productId: string; editionId: string };
type Rail = { books?: CatalogBook[]; items?: { productId: string }[] } & Record<string, unknown>;

const RECOVERABLE_ID = /^prd_gutenberg_(?:[1-9][0-9]{0,9}|pgau_[a-z0-9_]{1,90})$/;
/** The owner's free-rights lookup accepts at most 60 ids per call. */
export const RIGHTS_BATCH = 60;

/** Exact recommendation transports; anything else stays refused. */
export function recommendationRoute(request: Request): "read" | "event" | null {
  const url = new URL(request.url);
  const path = url.pathname;
  if (
    request.method === "GET" &&
    (path === "/api/fore/recommendations/home" || path === "/api/fore/recommendations/book")
  )
    return "read";
  if (request.method === "POST" && !url.search) {
    if (path === "/api/fore/recommendations/discover") return "read";
    if (path === "/api/fore/recommendations/event") return "event";
  }
  return null;
}

// Search engines, link previews and page-speed tools render pages with fresh
// storage on every visit; their traffic is not reading behaviour.
const CRAWLER =
  /bot\b|bot\/|crawler|spider|slurp|bingpreview|facebookexternalhit|embedly|outbrain|pinterest|vkshare|w3c_validator|whatsapp|google-inspectiontool|chrome-lighthouse|headlesschrome|gtmetrix|\bptst\b|mediapartners|feedfetcher|python-requests|scrapy|httpclient|wget|\bcurl\//i;
export function crawlerRequest(request: Request) {
  const agent = request.headers.get("user-agent") || "";
  return !agent || CRAWLER.test(agent);
}

export async function rightsCheckedRecommendations<T extends { rails?: unknown }>(
  data: T,
  lookup: (ids: string[]) => Promise<RightsRow[]>,
  present: (book: CatalogBook, row: RightsRow) => CatalogBook,
): Promise<T> {
  const rails = Array.isArray(data.rails) ? (data.rails as Rail[]) : [];
  const ids = [
    ...new Set(
      rails.flatMap((rail) =>
        (rail.books || [])
          .map((book) => book?.productId)
          .filter((id): id is string => typeof id === "string" && RECOVERABLE_ID.test(id)),
      ),
    ),
  ];
  const allowed = new Map<string, RightsRow>();
  for (let i = 0; i < ids.length; i += RIGHTS_BATCH)
    for (const row of await lookup(ids.slice(i, i + RIGHTS_BATCH)))
      if (row && typeof row.productId === "string") allowed.set(row.productId, row);
  const checked = rails
    .map((rail) => {
      const books = (rail.books || []).flatMap((book) => {
        const row = book?.productId ? allowed.get(book.productId) : undefined;
        if (!row || (book.editionId && book.editionId !== row.editionId)) return [];
        return [present(book, row)];
      });
      const kept = new Set(books.map((book) => book.productId));
      return {
        ...rail,
        books,
        items: (rail.items || []).filter((item) => kept.has(item.productId)),
      };
    })
    .filter((rail) => rail.books.length > 0);
  return { ...data, rails: checked };
}
