import { createFileRoute } from "@tanstack/react-router";
import { SiteShell } from "@/features/fore/App";
import { StorePage } from "@/features/fore/Store";
import { routeListingFirstPage } from "@/features/fore/seo-loader";

export const Route = createFileRoute("/new-and-noteworthy")({
  // The server's first paint includes the first shelf of books; in-app
  // navigation fetches it in the browser instead.
  loader: async ({ location }) => ({
    listInitial: await routeListingFirstPage("/new-and-noteworthy", location.searchStr),
  }),
  component: Page,
});
function Page() {
  const { listInitial } = Route.useLoaderData();
  return (
    <SiteShell title="Bookstore">
      <StorePage landingPath="/new-and-noteworthy" initial={listInitial} />
    </SiteShell>
  );
}
