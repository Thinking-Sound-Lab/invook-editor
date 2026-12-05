// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ChevronsUpDown,
  CircleHelp,
  House,
  LogOut,
  Moon,
  Plug,
  Plus,
  Search,
  Settings,
  Sun,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { CommandPalette } from "@/components/command-palette";
import { SiteLogo, SiteMark } from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { REPOSITORY } from "@/components/site/site-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { useHydrated } from "@/hooks/use-hydrated";
import { signInIsValid } from "@/lib/api";
import { signOut } from "@/lib/auth";
import { useSession, writeSession } from "@/lib/session";

type NavItem = {
  readonly href: string;
  readonly label: string;
  readonly short: string;
  readonly icon: LucideIcon;
};

/** The sidebar's groups, split by dashed lines. */
const NAV: readonly (readonly NavItem[])[] = [
  [
    { href: "/dashboard", label: "Home", short: "Home", icon: House },
    { href: "/upload", label: "New video", short: "New", icon: Upload },
  ],
  [{ href: "/connect", label: "Connect your AI", short: "Connect", icon: Plug }],
  [{ href: "/profile", label: "Settings", short: "Settings", icon: Settings }],
];

const HELP_HREF = `${REPOSITORY}#readme`;

/**
 * The signed-in frame, in the website's look: a sidebar and a top bar around
 * a raised panel that holds the page. Phones get a top bar and a bottom tab
 * bar instead. Visitors without a session are sent to sign-in and brought back.
 *
 * `--bottom-nav` is the height the tab bar takes, so a page can fill the rest.
 */
export function AppShell(props: { readonly children: ReactNode }) {
  const hydrated = useHydrated();
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (hydrated && !session) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    }
  }, [hydrated, session, router]);

  // A stored sign-in can outlive the API's memory of it (a local API forgets every
  // sign-in when it restarts). Check it on load and when the tab comes back.
  const token = session?.token ?? null;
  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    const check = () => {
      void signInIsValid(token).then((valid) => {
        if (!cancel && valid === false) {
          writeSession(null);
        }
      });
    };
    check();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        check();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancel = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [token]);

  const editing = pathname.startsWith("/edit");
  useEffect(() => {
    if (editing) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearching((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editing]);

  // The editor opens from Home, so Home stays lit there.
  const active = (href: string) =>
    pathname === href ||
    pathname.startsWith(`${href}/`) ||
    (href === "/dashboard" && pathname.startsWith("/edit"));

  // The editor is full screen, like a phone video editor: no frame around it.
  if (editing) {
    return (
      <div className="min-h-svh bg-background text-foreground [--bottom-nav:0px]">
        {hydrated && session ? props.children : <ShellLoading />}
      </div>
    );
  }

  const name = session?.displayName ?? "";
  return (
    <div className="min-h-svh bg-site-chrome font-sans text-site-strong [--bottom-nav:calc(4rem+env(safe-area-inset-bottom))] lg:[--bottom-nav:0px]">
      <aside
        aria-label="Main"
        className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col px-2.5 pt-3 pb-2.5 lg:flex"
      >
        <Link
          href="/dashboard"
          aria-label="Invook home"
          className="flex h-9 items-center self-start rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-site-brand"
        >
          <SiteLogo />
        </Link>
        <nav className="mt-5 flex flex-col">
          {NAV.map((group, index) => (
            <div
              key={index}
              className={cn(
                "flex flex-col gap-0.5",
                index > 0 &&
                  "mt-2 border-t border-dashed border-black/[0.12] pt-2 dark:border-white/[0.1]",
              )}
            >
              {group.map((item) => (
                <SideLink key={item.href} item={item} active={active(item.href)} />
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          {pathname.startsWith("/connect") ? null : <ConnectCard />}
          <AccountMenu name={name} placement="up" />
        </div>
      </aside>

      <div className="lg:pl-[236px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 bg-site-chrome/90 px-4 backdrop-blur-md sm:px-5 lg:pr-3 lg:pl-2">
          <Link href="/dashboard" aria-label="Invook home" className="lg:hidden">
            <SiteMark />
          </Link>
          <button
            type="button"
            onClick={() => setSearching(true)}
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            className="flex h-9 items-center gap-2.5 rounded-md text-[14px] text-site-weak transition-colors outline-none hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand max-lg:ml-auto max-lg:w-9 max-lg:justify-center lg:w-[320px] lg:bg-site-panel lg:px-3 lg:shadow-[inset_0_0_0_1px_var(--site-line)]"
          >
            <Search className="size-4 shrink-0" />
            <span className="hidden flex-1 text-left lg:block">Search videos…</span>
            <kbd className="hidden gap-1 font-sans text-[11px] lg:flex">
              <span className="rounded border border-site-line px-1">⌘</span>
              <span className="rounded border border-site-line px-1">K</span>
            </kbd>
          </button>
          <div className="flex items-center gap-1.5 lg:ml-auto">
            <a
              href={HELP_HREF}
              className="hidden h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-site-normal shadow-[inset_0_0_0_1px_var(--site-line)] transition-colors hover:bg-site-panel hover:text-site-strong sm:flex"
            >
              <CircleHelp className="size-3.5" />
              Help
            </a>
            <ThemeToggle className="hidden size-8 text-site-normal hover:bg-site-panel hover:text-site-strong lg:inline-flex" />
            <SiteButton href="/upload" size="sm" lead={<Plus />} className="hidden sm:inline-flex">
              New video
            </SiteButton>
            <div className="lg:hidden">
              <AccountMenu name={name} placement="down" compact />
            </div>
          </div>
        </header>

        <div className="lg:pr-2 lg:pb-2">
          <div className="flex min-h-[calc(100svh-3.5rem-var(--bottom-nav))] flex-col bg-site-panel lg:min-h-[calc(100svh-4rem)] lg:rounded-xl lg:shadow-[0_0_0_1px_var(--site-line),0_1px_2px_rgb(0_0_0/0.03)]">
            <div className="flex-1">{hydrated && session ? props.children : <ShellLoading />}</div>
            <footer className="hidden items-center justify-between gap-4 border-t border-site-line px-6 py-3 text-[13px] text-site-weak lg:flex">
              <span>Made for people who talk to camera</span>
              <span className="flex items-center gap-5">
                <a href={HELP_HREF} className="transition-colors hover:text-site-strong">
                  Docs
                </a>
                <a
                  href={`${REPOSITORY}/issues`}
                  className="transition-colors hover:text-site-strong"
                >
                  Report an issue
                </a>
                <a href={REPOSITORY} className="transition-colors hover:text-site-strong">
                  Source on GitHub
                </a>
              </span>
            </footer>
          </div>
        </div>
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-site-line bg-site-chrome/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
          {NAV.flat().map((item) => (
            <li key={item.href}>
              <TabLink item={item} active={active(item.href)} />
            </li>
          ))}
        </ul>
      </nav>

      {token ? (
        <CommandPalette open={searching} token={token} onClose={() => setSearching(false)} />
      ) : null}
    </div>
  );
}

function SideLink(props: { readonly item: NavItem; readonly active: boolean }) {
  const Icon = props.item.icon;
  return (
    <Link
      href={props.item.href}
      aria-current={props.active ? "page" : undefined}
      className={cn(
        "flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[14px] text-site-normal transition-colors outline-none hover:bg-black/[0.04] hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand dark:hover:bg-white/[0.05]",
        props.active &&
          "bg-black/[0.06] font-medium text-site-strong hover:bg-black/[0.07] dark:bg-white/[0.08] dark:hover:bg-white/[0.09]",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {props.item.label}
    </Link>
  );
}

function TabLink(props: { readonly item: NavItem; readonly active: boolean }) {
  const Icon = props.item.icon;
  return (
    <Link
      href={props.item.href}
      aria-current={props.active ? "page" : undefined}
      className={cn(
        "flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium text-site-weak transition-colors",
        props.active && "text-site-strong",
      )}
    >
      <span
        className={cn(
          "grid h-7 w-12 place-items-center rounded-md transition-colors",
          props.active && "bg-black/[0.06] dark:bg-white/[0.08]",
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      {props.item.short}
    </Link>
  );
}

/** The sidebar's suggestion: make the cut from an AI tool. */
function ConnectCard() {
  return (
    <div className="flex flex-col gap-3 rounded-lg bg-site-panel p-3.5 shadow-[0_0_0_1px_var(--site-line),0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="flex flex-col gap-1">
        <p className="text-[13px] font-medium text-site-strong">Edit from your AI</p>
        <p className="text-[12.5px] leading-snug text-site-weak">
          Ask Claude, ChatGPT or Cursor for the cut, then finish it here.
        </p>
      </div>
      <SiteButton href="/connect" size="sm" className="w-full">
        Connect
      </SiteButton>
    </div>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    parts.length > 1 ? `${parts[0]![0]}${parts.at(-1)![0]}` : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

function Avatar(props: { readonly name: string; readonly className?: string | undefined }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 shrink-0 place-items-center rounded-md bg-[linear-gradient(225deg,#f770e3_0%,#c33aae_100%)] text-[12px] font-semibold text-white",
        props.className,
      )}
    >
      {initials(props.name)}
    </span>
  );
}

/** The person's name, opening Settings, the theme, help and sign out. */
function AccountMenu(props: {
  readonly name: string;
  readonly placement: "up" | "down";
  readonly compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item =
    "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[14px] text-site-normal transition-colors hover:bg-site-surface hover:text-site-strong";
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={props.compact ? "Account" : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex items-center gap-2.5 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-site-brand",
          props.compact
            ? "p-0.5"
            : "w-full bg-site-panel p-2 shadow-[0_0_0_1px_var(--site-line)] transition-colors hover:bg-site-surface",
        )}
      >
        <Avatar name={props.name} className={props.compact ? "size-8" : undefined} />
        {props.compact ? null : (
          <>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-[13.5px] font-medium text-site-strong">
                {props.name}
              </span>
              <span className="truncate text-[12px] text-site-weak">Personal account</span>
            </span>
            <ChevronsUpDown className="size-4 text-site-weak" />
          </>
        )}
      </button>
      {open ? (
        <div
          role="menu"
          className={cn(
            "absolute z-40 w-60 rounded-lg bg-site-panel p-1.5 shadow-[0_16px_40px_-12px_rgb(0_0_0/0.35),0_0_0_1px_var(--site-line)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95",
            props.placement === "up" ? "bottom-full left-0 mb-2" : "top-full right-0 mt-2",
          )}
        >
          <p className="truncate px-2.5 pt-1.5 pb-2 text-[13px] text-site-weak">
            Signed in as <span className="font-medium text-site-strong">{props.name}</span>
          </p>
          <div className="my-1 border-t border-site-line" />
          <Link role="menuitem" href="/profile" className={item} onClick={() => setOpen(false)}>
            <Settings className="size-4" /> Settings
          </Link>
          <button
            role="menuitem"
            type="button"
            className={item}
            onClick={() => setTheme(dark ? "light" : "dark")}
          >
            {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {dark ? "Light theme" : "Dark theme"}
          </button>
          <a role="menuitem" href={HELP_HREF} className={item}>
            <CircleHelp className="size-4" /> Help
          </a>
          <div className="my-1 border-t border-site-line" />
          <button
            role="menuitem"
            type="button"
            className={cn(item, "hover:text-destructive")}
            onClick={() => {
              signOut();
              router.replace("/");
            }}
          >
            <LogOut className="size-4" /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

function ShellLoading() {
  return (
    <div className="grid min-h-[60svh] place-items-center">
      <span className="sr-only">Loading</span>
      <span className="size-6 animate-spin rounded-full border-2 border-site-line border-t-site-brand" />
    </div>
  );
}
