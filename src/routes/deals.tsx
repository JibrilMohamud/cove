import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { routeListingFirstPage } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/deals")({
  head: () => ({
    meta: [
      { title: "eBook Deals | Cove" },
      {
        name: "description",
        content: "Browse current ebook deals and limited-time offers on Cove.",
      },
    ],
    links: [{ rel: "canonical", href: "/deals" }],
  }),
  // The server's first paint includes the first shelf of books; in-app
  // navigation fetches it in the browser instead.
  loader: async ({ location }) => ({
    listInitial: await routeListingFirstPage("/deals", location.searchStr),
  }),
  component: Page,
});
function Page() {
  const { listInitial } = Route.useLoaderData();
  return (
    <SiteShell title="Deals">
      <StorePage landingPath="/deals" initial={listInitial} />
    </SiteShell>
  );
}
