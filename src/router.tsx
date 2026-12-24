import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Storefront-style instant navigation: a link's code and public data load
    // while the pointer rests on it (or on touchstart), so the click shows the
    // page at once. Preloaded data that is not used within a minute is
    // dropped, so a later visit always reads the current rights-checked view.
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadGcTime: 60_000,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
