/**
 * Speculation Rules for server-rendered storefront documents (the bookstore
 * home), whose links are ordinary document navigations.
 *
 * - Hovering a book, category or author link for a moment prefetches that
 *   page's HTML (from the edge cache when warm), so the click skips the wait
 *   for the first byte. A prefetch runs no script, so hovering alone never
 *   records a visit.
 * - Pressing on such a link prerenders it, so the page is ready when the
 *   click completes.
 *
 * Only public catalogue pages qualify. Browsers without support ignore the
 * rules; nothing else changes.
 */
const CATALOGUE = [
  { href_matches: "/books/*" },
  { href_matches: "/book/*" },
  { href_matches: "/ebooks/*" },
  { href_matches: "/author/*" },
];

export const storefrontSpeculationRules = JSON.stringify({
  prefetch: [{ source: "document", where: { or: CATALOGUE }, eagerness: "moderate" }],
  prerender: [{ source: "document", where: { or: CATALOGUE }, eagerness: "conservative" }],
});

type Rewriter = {
  on(
    selector: string,
    handler: {
      element(element: { append(content: string, options: { html: boolean }): unknown }): void;
    },
  ): Rewriter;
  transform(response: Response): Response;
};

/** Adds the rules to a successful HTML response; anything else is unchanged. */
export function withSpeculationRules(response: Response): Response {
  const HTMLRewriter = (globalThis as { HTMLRewriter?: new () => Rewriter }).HTMLRewriter;
  if (
    !HTMLRewriter ||
    response.status !== 200 ||
    !(response.headers.get("content-type") || "").startsWith("text/html")
  )
    return response;
  return new HTMLRewriter()
    .on("head", {
      element(head) {
        head.append(`<script type="speculationrules">${storefrontSpeculationRules}</script>`, {
          html: true,
        });
      },
    })
    .transform(response);
}
