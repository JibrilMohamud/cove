import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { AuthorProfilePage } from "@/features/fore/AuthorProfile";
import { loadAuthorFirstPage, loadAuthorSeo, seoHead } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/author/$id")({
  loader: async ({ params }) => {
    // The server's first paint includes the author's first books; in-app
    // navigation keeps fetching them in the browser.
    const [seo, firstPage] = await Promise.all([
      loadAuthorSeo({ data: { ref: params.id } }),
      typeof window === "undefined"
        ? loadAuthorFirstPage({ data: { ref: params.id } }).catch(() => null)
        : null,
    ]);
    return { seo, firstPage };
  },
  head: ({ loaderData }) => seoHead(loaderData?.seo),
  component: Page,
});
function Page() {
  const { id } = Route.useParams();
  const { firstPage } = Route.useLoaderData();
  return (
    <SiteShell title="Author">
      <AuthorProfilePage authorRef={id} firstPage={firstPage} />
    </SiteShell>
  );
}
