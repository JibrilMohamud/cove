import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { routeListingFirstPage } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/preorders")({
  head: () => ({
    meta: [
      { title: "Upcoming eBooks & Preorders | Cove" },
      { name: "description", content: "Browse upcoming ebooks and preorder listings on Cove." },
    ],
    links: [{ rel: "canonical", href: "/preorders" }],
  }),
  // The server's first paint includes the first shelf of books; in-app
  // navigation fetches it in the browser instead.
  loader: async ({ location }) => ({
    listInitial: await routeListingFirstPage("/preorders", location.searchStr),
  }),
  component: Page,
});
function Page() {
  const { listInitial } = Route.useLoaderData();
  return (
    <SiteShell title="Coming soon">
      <StorePage landingPath="/preorders" initial={listInitial} />
    </SiteShell>
  );
}
