import { createFileRoute, redirect } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { loadCategorySeo, seoHead } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/ebooks/$")({
  // Bare /ebooks (often with ?taxonomy=) has no landing page of its own: the
  // bookstore home lists every ebook and filters by the same query.
  beforeLoad: ({ params }) => {
    if (!String((params as { _splat?: string })._splat || "").replace(/\/+$/, ""))
      throw redirect({ to: "/", search: true, replace: true, statusCode: 308 });
  },
  loader: ({ params }) => loadCategorySeo({ data: { path: String((params as any)._splat || "") } }),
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
