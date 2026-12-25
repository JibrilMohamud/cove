import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { routeListingFirstPage } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/new-releases")({
  head: () => ({
    meta: [
      { title: "New eBook Releases | Cove" },
      { name: "description", content: "Browse recently released ebooks on Cove." },
    ],
    links: [{ rel: "canonical", href: "/new-releases" }],
  }),
  // The server's first paint includes the first shelf of books; in-app
  // navigation fetches it in the browser instead.
  loader: async ({ location }) => ({
    listInitial: await routeListingFirstPage("/new-releases", location.searchStr),
  }),
  component: Page,
});
function Page() {
  const { listInitial } = Route.useLoaderData();
  return (
    <SiteShell title="New releases">
      <StorePage landingPath="/new-releases" initial={listInitial} />
    </SiteShell>
  );
}
