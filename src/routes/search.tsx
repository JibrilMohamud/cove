import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { routeListingFirstPage } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/search")({
  head: () => ({
    meta: [{ title: "Search eBooks | Cove" }, { name: "robots", content: "noindex,follow" }],
    links: [{ rel: "canonical", href: "/search" }],
  }),
  // The server's first paint includes the first shelf of books; in-app
  // navigation fetches it in the browser instead.
  loader: async ({ location }) => ({
    listInitial: await routeListingFirstPage("/search", location.searchStr),
  }),
  component: Page,
});
function Page() {
  const { listInitial } = Route.useLoaderData();
  return (
    <SiteShell title="Search">
      <StorePage landingPath="/search" initial={listInitial} />
    </SiteShell>
  );
}
