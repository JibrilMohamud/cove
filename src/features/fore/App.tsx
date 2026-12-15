import type { AuthMode } from "./Auth";
import type { StorefrontBootstrap } from "./storefront-bootstrap";
import { ConnectionNotice } from "./ConnectionNotice";
import { CoveRequestError } from "./api-transport";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Headphones,
  Music2,
  LibraryBig,
  BarChart3,
  ShoppingCart,
  Building2,
  Bell,
  Inbox,
  Settings,
  LogOut,
  Network,
  Users,
  LifeBuoy,
} from "lucide-react";
import { setOfflineAccount } from "./offline-account";
import { lazy, Suspense, useState, useEffect, useCallback, useRef, type ReactNode } from "react";
import {
  BookOpen,
  Library,
  Highlighter,
  BookA,
  Download,
  Search,
  Menu,
  UserRound,
  ArrowUpRight,
  ChevronRight,
  X,
} from "lucide-react";
import { Toaster, toast } from "sonner";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { AccountContext, api, type AccountData } from "./client";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import "./fore.css";
import "./legal.css";
import "./account-menu.css";
import {
  StorefrontLocaleControl,
  StorefrontLocaleProvider,
  useStorefrontLocale,
} from "./localization";
import { useUiText } from "./ui-text";
// Auth and offline/reader mutation tools are never rendered or invoked during SSR.
// Leave them in client-only chunks instead of evaluating them on a cold homepage.
const AuthDialog = lazy(() => import("./Auth").then((module) => ({ default: module.AuthDialog })));

const nav = [
  ["/", "nav.bookstore", "Bookstore", BookOpen],
  ["/audiobooks", "nav.audiobooks", "Audiobooks", Headphones],
  ["/sounds", "nav.sounds", "Cove Sounds", Music2],
  ["/library", "nav.library", "My library", Library],
  ["/cart", "nav.cart", "Cart", ShoppingCart],
  ["/community", "nav.community", "Community", Users],
  ["/shelves", "nav.shelves", "Shelves", LibraryBig],
  ["/stats", "nav.stats", "Stats", BarChart3],
  ["/highlights", "nav.highlights", "Highlights & notes", Highlighter],
  ["/definitions", "nav.definitions", "Word collection", BookA],
  ["/downloads", "nav.downloads", "Downloads", Download],
  ["/publishing", "nav.publishing", "Cove Publishing", Building2],
  ["/help", "nav.help", "Help & support", LifeBuoy],
] as const;
export function CoveProvider({
  children,
  initialStorefront,
}: {
  children: ReactNode;
  initialStorefront?: StorefrontBootstrap["context"];
}) {
  const queryClient = useQueryClient();
  const lastAccount = useRef<string | null | undefined>(undefined);
  const [data, setData] = useState<AccountData>({
    user: null,
    library: [],
    annotations: [],
    bookmarks: [],
    definitions: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null);
  const reloadVersion = useRef(0);
  const [auth, setAuth] = useState<AuthMode | null>(null);
  // Makes the client-hydrated state observable to device QA and diagnostics.
  // Static SSR links remain usable before this point.
  useEffect(() => {
    document.documentElement.dataset.coveClientReady = "true";
    return () => {
      delete document.documentElement.dataset.coveClientReady;
    };
  }, []);
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const mode = p.get("auth");
    if (["login", "signup", "new-password"].includes(mode || "")) {
      setAuth(mode as AuthMode);
      if (p.get("authError"))
        toast.error(
          "The sign-in link could not be used. Try signing in with your verified email or request a new link.",
        );
      history.replaceState(null, "", location.pathname);
    }
  }, []);
  const accountRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      reloadVersion.current++;
      accountRequest.current?.abort();
    },
    [],
  );
  const reload = useCallback(async () => {
    accountRequest.current?.abort();
    const controller = new AbortController();
    accountRequest.current = controller;
    const version = ++reloadVersion.current;
    try {
      const next = await api<AccountData>("/account", "GET", undefined, {
        signal: controller.signal,
      });
      if (version !== reloadVersion.current) return;
      const nextAccount = next.user?.id || null;
      await setOfflineAccount(nextAccount).catch(() => {});
      if (version !== reloadVersion.current) return;
      if (lastAccount.current !== undefined && lastAccount.current !== nextAccount) {
        await queryClient.cancelQueries();
        if (version !== reloadVersion.current) return;
        queryClient.clear();
      }
      lastAccount.current = nextAccount;
      setData(next);
      setError("");
      setErrorRequestId(null);
    } catch (e) {
      if (version !== reloadVersion.current) return;
      setError((e as Error).message);
      setErrorRequestId(e instanceof CoveRequestError ? e.requestId : null);
      if (e instanceof CoveRequestError && [401, 403].includes(e.status)) {
        await setOfflineAccount(null).catch(() => {});
        if (version !== reloadVersion.current) return;
        queryClient.clear();
        lastAccount.current = null;
        setData({ user: null, library: [], annotations: [], bookmarks: [], definitions: [] });
      }
    } finally {
      if (version === reloadVersion.current) setLoading(false);
    }
  }, [queryClient]);
  useEffect(() => {
    // Offline saves and push opt-in prepare the worker explicitly. A first
    // bookstore visit must not download the complete offline reader bundle.
    reload();
  }, [reload]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === "cove:offline-account:v1") void reload();
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [reload]);
  useEffect(() => {
    let disposed = false;
    let unregister: (() => void) | undefined;
    void import("./webmcp")
      .then(({ registerReadingTools }) => {
        if (!disposed) unregister = registerReadingTools(reload);
      })
      .catch(() => {
        // A missing optional browser tool must not interrupt the bookstore.
      });
    return () => {
      disposed = true;
      unregister?.();
    };
  }, [reload]);
  const userId = data.user?.id;
  useEffect(() => {
    if (!userId) return;
    let disposed = false;
    const flush = () => {
      // Only signed-in browsers need offline mutation replay. A logout can
      // unmount this effect while the chunks are loading: never replay for
      // that stale account after cleanup.
      void Promise.all([import("./reading-activity"), import("./offline-reader-mutations")])
        .then(([sessions, mutations]) => {
          if (disposed) return;
          void sessions.flushSessions(userId).catch(() => {});
          void mutations.flushReaderMutations(userId).catch(() => {});
        })
        .catch(() => {
          // Preserve queued offline writes; a later online event retries them.
        });
    };
    flush();
    window.addEventListener("online", flush);
    return () => {
      disposed = true;
      window.removeEventListener("online", flush);
    };
  }, [userId]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLTextAreaElement)
      ) {
        const input = document.querySelector<HTMLInputElement>(".catalog-search input");
        if (input) {
          e.preventDefault();
          input.focus();
        }
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);
  return (
    <AccountContext.Provider
      value={{
        data,
        loading,
        error,
        errorRequestId,
        reload,
        signIn: () => setAuth("login"),
        signUp: () => setAuth("signup"),
      }}
    >
      <StorefrontLocaleProvider key={data.user?.id || "guest"} initialContext={initialStorefront}>
        {children}
        {auth && (
          <Suspense fallback={null}>
            <AuthDialog mode={auth} onChange={setAuth} onSuccess={reload} />
          </Suspense>
        )}
        <Toaster theme="dark" position="bottom-right" richColors />
      </StorefrontLocaleProvider>
    </AccountContext.Provider>
  );
}
export function SiteShell({
  children,
  active = "/",
  title = "Bookstore",
}: {
  children: ReactNode;
  active?: string;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const store = useStorefrontLocale();
  const ui = useUiText();
  const links = (
    <>
      <Link to="/" className="brand" onClick={() => setOpen(false)}>
        <span className="brand-mark">
          <BookOpen size={25} strokeWidth={1.7} />
        </span>
        cove<span className="brand-period">.</span>
      </Link>
      <div className="nav-label">{store.t("shell.yourReadingRoom", "YOUR READING ROOM")}</div>
      <nav className="main-nav" aria-label={ui("Primary")}>
        {nav.map(([href, key, fallback, Icon]) => (
          <Link
            to={href}
            className={active === href ? "active" : ""}
            key={href}
            onClick={() => setOpen(false)}
            preload={false}
          >
            <Icon size={19} strokeWidth={1.7} />
            {store.t(key, fallback)}
            {active === href && <ChevronRight size={15} className="nav-chevron" />}
          </Link>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <p>
          {store.t("shell.tagline1", "A good book is")}
          <br />
          {store.t("shell.tagline2", "always a beginning.")}
        </p>
        <span>{store.t("shell.tagline3", "YOUR BOOKSTORE. YOUR READING ROOM.")}</span>
        <nav className="sidebar-legal-links" aria-label={ui("Legal information")}>
          <a href="/terms">{ui("Terms")}</a>
          <a href="/privacy">{ui("Privacy")}</a>
          <a href="/copyright">{ui("Copyright")}</a>
        </nav>
      </div>
    </>
  );
  return (
    <div className="fore-app">
      <a className="skip-link" href="#fore-main">
        {store.t("shell.skip", "Skip to main content")}
      </a>
      <aside className="sidebar" aria-label={ui("Desktop navigation")}>
        {links}
      </aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={store.direction === "rtl" ? "right" : "left"}
          className="mobile-sidebar"
        >
          <SheetTitle className="sr-only">{ui("Navigation")}</SheetTitle>
          {links}
        </SheetContent>
      </Sheet>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-only"
              onClick={() => setOpen(true)}
              aria-label={store.t("shell.openNav", "Open navigation")}
            >
              <Menu size={22} />
            </button>
            <span>{store.t("shell.readingRoom", "Reading room")}</span>
            <ChevronRight size={13} />
            <strong>{ui(title)}</strong>
          </div>
          <div className="topbar-actions">
            <StorefrontLocaleControl />
            <AccountButton />
          </div>
        </header>
        <main id="fore-main" tabIndex={-1} className="content">
          <ConnectionNotice />
          {children}
        </main>
        <footer className="cove-site-footer" aria-label={ui("Cove legal and account links")}>
          <span>© {new Date().getFullYear()} Cove</span>
          <nav aria-label={ui("Footer")}>
            <a href="/terms">{ui("Terms of Service")}</a>
            <a href="/privacy">{ui("Privacy Policy")}</a>
            <a href="/copyright">{ui("Copyright & DMCA")}</a>
            <a href="/help">{ui("Help & support")}</a>
            <a href="/sounds">{ui("Cove Sounds")}</a>
            <a href="/soundtracks">{ui("Soundtrack licenses")}</a>
            <a href="/status">{ui("Service status")}</a>
            <a href="/privacy#contact-us">{ui("Contact & privacy requests")}</a>
          </nav>
        </footer>
      </div>
    </div>
  );
}
import { useAccount } from "./client";
function AccountButton() {
  const { data, signIn, signUp, reload } = useAccount();
  const store = useStorefrontLocale();
  const ui = useUiText();
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await api("/auth/logout", "POST", {});
      await reload();
      window.location.assign("/");
    } catch (error) {
      toast.error((error as Error).message);
      setSigningOut(false);
    }
  }
  return data.user ? (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="cove-avatar-trigger"
          aria-label={ui("Open account menu")}
          title={data.user.name || data.user.username || store.t("account.mine", "My account")}
        >
          <span className="avatar" aria-hidden="true">
            {(data.user.name || data.user.username || data.user.email || "R")
              .slice(0, 1)
              .toUpperCase()}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={10} className="cove-account-menu">
        <DropdownMenuLabel className="cove-account-menu-id">
          <strong>{data.user.name || store.t("account.mine", "My account")}</strong>
          <small>{data.user.username ? `@${data.user.username}` : data.user.email}</small>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            to="/community"
            search={{ profile: data.user.username || data.user.id }}
            preload={false}
          >
            <UserRound size={17} />
            {ui("Profile")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/profile" search={{ section: "received" }} preload={false}>
            <Inbox size={17} />
            {ui("Shared inbox")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/notifications" preload={false}>
            <Bell size={17} />
            {ui("Notifications")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings" search={{ tab: "network" }} preload={false}>
            <Network size={17} />
            {ui("Network")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link to="/cart" preload={false}>
            <ShoppingCart size={17} />
            {ui("Cart")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link to="/settings" preload={false}>
            <Settings size={17} />
            {ui("Settings")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          className="cove-account-signout"
          onSelect={() => void signOut()}
          disabled={signingOut}
        >
          <LogOut size={17} />
          {signingOut ? ui("Signing out…") : ui("Sign out")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : (
    <div className="account-actions">
      <button className="text-link" onClick={signIn}>
        {store.t("account.login", "Log in")}
      </button>
      <button className="button gold compact" onClick={signUp}>
        {store.t("account.create", "Create account")} <ArrowUpRight size={15} />
      </button>
    </div>
  );
}
