import { createFileRoute, redirect } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { loadCategoryFirstPage, loadCategorySeo, seoHead } from "@/features/fore/seo-loader";
import type { StorefrontBootstrap } from "@/features/fore/storefront-bootstrap";

export const Route = createFileRoute("/ebooks/$")({
  // Bare /ebooks (often with ?taxonomy=) has no landing page of its own: the
  // bookstore home lists every ebook and filters by the same query.
  beforeLoad: ({ params, search }) => {
    if (!String((params as { _splat?: string })._splat || "").replace(/\/+$/, "")) {
      // One category in the query: that category's page. Otherwise the
      // bookstore home, which filters by the same query.
      const taxonomy = (search as { taxonomy?: unknown }).taxonomy;
      if (
        Object.keys(search).length === 1 &&
        typeof taxonomy === "string" &&
        /^[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(taxonomy)
      )
        throw redirect({ href: `/ebooks/${taxonomy}`, statusCode: 308 });
      throw redirect({ to: "/", search: true, replace: true, statusCode: 308 });
    }
  },
  loader: async ({ params, location }) => {
    const path = String((params as { _splat?: string })._splat || "");
    // The server's first paint includes the first shelf of books. In-app
    // navigation keeps fetching it in the browser, so it never waits on this.
    const shelf =
      typeof window === "undefined" && !location.searchStr
        ? loadCategoryFirstPage({ data: { path } }).catch(() => null)
        : null;
    const seo = await loadCategorySeo({ data: { path } });
    // Short category addresses (/ebooks/classics) move to the full one at
    // once, without waiting for a shelf the redirect would throw away.
    if (seo?.redirectTo) throw redirect({ href: seo.redirectTo, statusCode: 301 });
    const firstPage = await shelf;
    const initial: StorefrontBootstrap | null = firstPage ? JSON.parse(firstPage) : null;
    return { seo, initial };
  },
  head: ({ loaderData }) => seoHead(loaderData?.seo),
  component: Page,
});
function Page() {
  const { _splat } = Route.useParams();
  const path = `/ebooks/${_splat || ""}`.replace(/\/$/, "");
  const { initial } = Route.useLoaderData();
  return (
    <SiteShell title="Browse eBooks">
      <StorePage landingPath={path} initial={initial} />
    </SiteShell>
  );
}
