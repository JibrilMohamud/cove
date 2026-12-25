import { Link } from "@tanstack/react-router";
import { Bell, Inbox, LogOut, Network, Settings, ShoppingCart, UserRound } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { AccountData } from "./client";
import { useStorefrontLocale } from "./localization";
import { useUiText } from "./ui-text";

/**
 * The signed-in account menu. Loaded on demand: signed-out visitors, most of
 * the storefront's traffic, never download its menu and positioning code.
 */
export function AccountMenu({
  user,
  signingOut,
  signOut,
  defaultOpen = false,
}: {
  user: NonNullable<AccountData["user"]>;
  signingOut: boolean;
  signOut: () => Promise<void>;
  defaultOpen?: boolean;
}) {
  const data = { user };
  const store = useStorefrontLocale();
  const ui = useUiText();
  return (
    <DropdownMenu defaultOpen={defaultOpen}>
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
  );
}
