import { createFileRoute, redirect } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { loadCategorySeo, seoHead } from "@/features/fore/seo-loader";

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
  loader: async ({ params }) => {
    const seo = await loadCategorySeo({
      data: { path: String((params as { _splat?: string })._splat || "") },
    });
    // Short category addresses (/ebooks/classics) move to the full one.
    if (seo?.redirectTo) throw redirect({ href: seo.redirectTo, statusCode: 301 });
    return seo;
  },
  head: ({ loaderData }) => seoHead(loaderData),
  component: Page,
});
function Page() {
  const { _splat } = Route.useParams();
  const path = `/ebooks/${_splat || ""}`.replace(/\/$/, "");
  return (
    <SiteShell title="Browse eBooks">
      <StorePage landingPath={path} />
    </SiteShell>
  );
}
