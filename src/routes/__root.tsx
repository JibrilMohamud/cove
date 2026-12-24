import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { CoveProvider } from "../features/fore/App";
import type { StorefrontBootstrap } from "../features/fore/storefront-bootstrap";

function useInitialStorefront() {
  return useRouterState({
    select: (state) => {
      for (const match of state.matches) {
        const data = match.loaderData as
          { storefrontBootstrap?: StorefrontBootstrap | null } | undefined;
        if (data?.storefrontBootstrap) return data.storefrontBootstrap;
      }
      return undefined;
    },
  });
}

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-serif text-7xl font-semibold text-primary">404</h1>
        <h2 className="mt-4 font-serif text-xl text-foreground">This page is unbound</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Back to library
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="font-serif text-xl text-foreground">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong. Try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-full bg-primary px-5 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-full border border-border bg-background px-5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#071426" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "mobile-web-app-capable", content: "yes" },
      { title: "Cove — Bookstore & Reading Room" },
      {
        name: "description",
        content:
          "Discover ebooks and audiobooks, follow authors, build your library, and read with accessible, distraction-free tools.",
      },
      { name: "robots", content: "index,follow,max-image-preview:large" },
      { property: "og:title", content: "Cove — Bookstore & Reading Room" },
      {
        property: "og:description",
        content:
          "Discover ebooks and audiobooks, follow authors, build your library, and read with accessible, distraction-free tools.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Cove — Bookstore & Reading Room" },
      {
        name: "twitter:description",
        content:
          "Discover ebooks and audiobooks, follow authors, build your library, and read with accessible, distraction-free tools.",
      },
    ],
    links: [
      // Covers come from the image CDN: open that connection with the page.
      { rel: "preconnect", href: "https://covers.covereads.com" },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", type: "image/x-icon" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/cove-192.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const initial = useInitialStorefront();
  return (
    <html
      lang={initial?.context.locale || "en"}
      dir={initial?.context.direction || "ltr"}
      suppressHydrationWarning
    >
      <head>
        <HeadContent />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=JSON.parse(localStorage.getItem("fore:preferences:v2")||"{}");var t=p.theme||"dark";if(t==="system")t=matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light";document.documentElement.dataset.theme=t;document.documentElement.classList.toggle("dark",t==="dark"||t==="oled");document.documentElement.style.colorScheme=t==="light"?"light":"dark";var b=p.blueLight||"auto";if(b==="auto"){var h=new Date().getHours();b=(h>=21||h<6)?"medium":"off"}document.documentElement.dataset.warmth=b}catch(e){}})();`,
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const initial = useInitialStorefront();
  return (
    <QueryClientProvider client={queryClient}>
      <CoveProvider initialStorefront={initial?.context}>
        <Outlet />
      </CoveProvider>
    </QueryClientProvider>
  );
}
