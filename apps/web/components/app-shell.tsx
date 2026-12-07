// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  ChevronsUpDown,
  CircleHelp,
  CreditCard,
  Folder,
  House,
  LogOut,
  Menu,
  Moon,
  Plug,
  Plus,
  Search,
  Settings,
  Sun,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { CommandPalette } from "@/components/command-palette";
import { SiteLogo } from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { REPOSITORY } from "@/components/site/site-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { useHydrated } from "@/hooks/use-hydrated";
import { useSignInCheck } from "@/hooks/use-sign-in-check";
import { signOut } from "@/lib/auth";
import { sellsPlans } from "@/lib/billing";
import { useSession } from "@/lib/session";

type NavItem = {
  readonly href: string;
  readonly label: string;
  readonly icon: LucideIcon;
  /** Shown only on a server that sells plans (ADR 0049). */
  readonly paid?: boolean;
};

/** The sidebar's groups, split by dashed lines. */
const NAV: readonly (readonly NavItem[])[] = [
  [
    { href: "/dashboard", label: "Home", icon: House },
    { href: "/projects", label: "Projects", icon: Folder },
  ],
  [{ href: "/connect", label: "Connect your AI", icon: Plug }],
  [
    { href: "/plans", label: "Plans", icon: CreditCard, paid: true },
    { href: "/profile", label: "Settings", icon: Settings },
  ],
];

const HELP_HREF = `${REPOSITORY}#readme`;
const MENU_ID = "app-menu";

/**
 * The signed-in frame, in the website's look: a sidebar and a top bar around
 * a raised panel that holds the page. Below 1024 px the sidebar moves into a
 * drawer that the menu button at the top left opens. Visitors without a
 * session are sent to sign-in and brought back.
 */
export function AppShell(props: { readonly children: ReactNode }) {
  const hydrated = useHydrated();
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [searching, setSearching] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);

  useEffect(() => {
    if (hydrated && !session) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.replace(`/sign-in?next=${encodeURIComponent(next)}`);
    }
  }, [hydrated, session, router]);

  // Renews an expired Supabase sign-in before the pages use it, and drops one the
  // API no longer knows (a local API forgets every sign-in when it restarts).
  const token = session?.token ?? null;
  const ready = useSignInCheck(token);
  const signedIn = hydrated && session !== null && ready;

  const [paid, setPaid] = useState(false);
  useEffect(() => {
    if (!token || !ready) {
      return;
    }
    let cancel = false;
    void sellsPlans(token).then((sells) => !cancel && setPaid(sells));
    return () => {
      cancel = true;
    };
  }, [token, ready]);

  const editing = pathname.startsWith("/edit");
  useEffect(() => {
    if (editing) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setMenuOpen(false);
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
      <div className="min-h-svh bg-background text-foreground">
        {signedIn ? props.children : <ShellLoading />}
      </div>
    );
  }

  const name = session?.displayName ?? "";
  const showConnect = !pathname.startsWith("/connect");
  return (
    <div className="min-h-svh bg-site-chrome font-sans text-site-strong">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[236px] flex-col px-2.5 pt-3 pb-2.5 lg:flex">
        <Sidebar name={name} active={active} showConnect={showConnect} paid={paid} />
      </aside>

      <MenuDrawer open={menuOpen} onClose={closeMenu}>
        <Sidebar
          name={name}
          active={active}
          showConnect={showConnect}
          paid={paid}
          onClose={closeMenu}
        />
      </MenuDrawer>

      <div className="lg:pl-[236px]">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 bg-site-chrome/90 px-4 backdrop-blur-md sm:px-5 lg:pr-3 lg:pl-2">
          <div className="flex items-center gap-1.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="Open menu"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              aria-controls={MENU_ID}
              className="-ml-1.5 grid size-9 place-items-center rounded-md text-site-strong transition-colors outline-none hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-site-brand dark:hover:bg-white/[0.05]"
            >
              <Menu className="size-5" />
            </button>
            <Link
              href="/dashboard"
              aria-label="Invook home"
              className="flex h-9 items-center rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-site-brand"
            >
              <SiteLogo />
            </Link>
          </div>
          <button
            type="button"
            onClick={() => setSearching(true)}
            aria-label="Search"
            aria-keyshortcuts="Meta+K Control+K"
            className="flex h-9 items-center gap-2.5 rounded-md text-[14px] text-site-weak transition-colors outline-none hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand max-lg:ml-auto max-lg:w-9 max-lg:justify-center lg:w-[320px] lg:bg-site-panel lg:px-3 lg:shadow-[inset_0_0_0_1px_var(--site-line)]"
          >
            <Search className="size-4 shrink-0" />
            <span className="hidden flex-1 text-left lg:block">Search projects…</span>
            <kbd className="hidden gap-1 font-sans text-[11px] lg:flex">
              <span className="rounded border border-site-line px-1">⌘</span>
              <span className="rounded border border-site-line px-1">K</span>
            </kbd>
          </button>
          <div className="flex items-center gap-1.5 lg:ml-auto">
            <a
              href={HELP_HREF}
              className="hidden h-8 sm:flex items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium text-site-normal shadow-[inset_0_0_0_1px_var(--site-line)] transition-colors hover:bg-site-panel hover:text-site-strong"
            >
              <CircleHelp className="size-3.5" />
              Help
            </a>
            <ThemeToggle className="hidden size-8 text-site-normal hover:bg-site-panel hover:text-site-strong lg:inline-flex" />
            <SiteButton href="/upload" size="sm" lead={<Plus />}>
              New video
            </SiteButton>
          </div>
        </header>

        <div className="lg:pr-2 lg:pb-2">
          <div className="flex min-h-[calc(100svh-3.5rem)] flex-col bg-site-panel lg:min-h-[calc(100svh-4rem)] lg:rounded-xl lg:shadow-[0_0_0_1px_var(--site-line),0_1px_2px_rgb(0_0_0/0.03)]">
            <div className="flex-1">{signedIn ? props.children : <ShellLoading />}</div>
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

      {token ? (
        <CommandPalette open={searching} token={token} onClose={() => setSearching(false)} />
      ) : null}
    </div>
  );
}

/**
 * The sidebar's contents: the logo, the pages, the card about connecting an
 * AI and the account menu. The desktop sidebar and the phone drawer share it;
 * the drawer adds a close button.
 */
function Sidebar(props: {
  readonly name: string;
  readonly active: (href: string) => boolean;
  readonly showConnect: boolean;
  readonly paid: boolean;
  readonly onClose?: (() => void) | undefined;
}) {
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/dashboard"
          aria-label="Invook home"
          className="flex h-9 items-center rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-site-brand"
        >
          <SiteLogo />
        </Link>
        {props.onClose ? (
          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close menu"
            className="grid size-9 place-items-center rounded-md text-site-normal transition-colors outline-none hover:bg-black/[0.04] hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand dark:hover:bg-white/[0.05]"
          >
            <X className="size-5" />
          </button>
        ) : null}
      </div>
      <nav aria-label="Main" className="mt-5 flex flex-col">
        {NAV.map((group, index) => (
          <div
            key={index}
            className={cn(
              "flex flex-col gap-0.5",
              index > 0 &&
                "mt-2 border-t border-dashed border-black/[0.12] pt-2 dark:border-white/[0.1]",
            )}
          >
            {group
              .filter((item) => props.paid || !item.paid)
              .map((item) => (
                <SideLink key={item.href} item={item} active={props.active(item.href)} />
              ))}
          </div>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-2 pt-6">
        {props.showConnect ? <ConnectCard /> : null}
        <AccountMenu name={props.name} paid={props.paid} />
      </div>
    </>
  );
}

/**
 * The sidebar as a drawer from the left, for screens under 1024 px. It is a
 * modal `<dialog>`, so focus stays inside, Escape closes it and focus returns
 * to the menu button. A tap on the backdrop or on any link closes it too.
 */
function MenuDrawer(props: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly children: ReactNode;
}) {
  const { open, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }
    if (open && !element.open) {
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  // Keep the page still behind the drawer, and put the drawer away if the
  // window grows wide enough for the sidebar.
  useEffect(() => {
    if (!open) {
      return;
    }
    const root = document.documentElement;
    const { overflow, scrollbarGutter } = root.style;
    // Keep the scrollbar's room so the page does not shift sideways under the lock.
    root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    // 64rem is Tailwind's lg, where the sidebar shows, whatever the browser's font size.
    const wide = window.matchMedia("(min-width: 64rem)");
    const onWide = () => wide.matches && onClose();
    wide.addEventListener("change", onWide);
    return () => {
      root.style.overflow = overflow;
      root.style.scrollbarGutter = scrollbarGutter;
      wide.removeEventListener("change", onWide);
    };
  }, [open, onClose]);

  const onClick = (event: MouseEvent<HTMLDialogElement>) => {
    const target = event.target as Element;
    if (target === event.currentTarget) {
      // The dialog fills its box, so a click on the dialog itself is on the backdrop.
      const box = event.currentTarget.getBoundingClientRect();
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (!inside) {
        onClose();
      }
    } else if (target.closest("a")) {
      onClose();
    }
  };

  return (
    <dialog
      ref={dialog}
      id={MENU_ID}
      aria-label="Menu"
      onClose={onClose}
      onClick={onClick}
      className="fixed inset-y-0 right-auto left-0 m-0 h-full max-h-none w-[280px] max-w-[85vw] flex-col overflow-y-auto border-0 bg-site-chrome px-2.5 pt-3 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-site-strong shadow-[0_0_0_1px_var(--site-line),0_24px_60px_-12px_rgb(0_0_0/0.35)] backdrop:bg-black/40 open:flex motion-safe:open:animate-in motion-safe:open:duration-300 motion-safe:open:slide-in-from-left motion-safe:open:backdrop:animate-in motion-safe:open:backdrop:fade-in-0"
    >
      {props.children}
    </dialog>
  );
}

function SideLink(props: { readonly item: NavItem; readonly active: boolean }) {
  const Icon = props.item.icon;
  return (
    <Link
      href={props.item.href}
      aria-current={props.active ? "page" : undefined}
      className={cn(
        "flex h-10 items-center gap-2.5 rounded-md px-2.5 text-[15px] text-site-normal transition-colors outline-none hover:bg-black/[0.04] hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand lg:h-8 lg:text-[14px] dark:hover:bg-white/[0.05]",
        props.active &&
          "bg-black/[0.06] font-medium text-site-strong hover:bg-black/[0.07] dark:bg-white/[0.08] dark:hover:bg-white/[0.09]",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {props.item.label}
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

function Avatar(props: { readonly name: string }) {
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-md bg-[linear-gradient(225deg,#f770e3_0%,#c33aae_100%)] text-[12px] font-semibold text-white"
    >
      {initials(props.name)}
    </span>
  );
}

/** The person's name, opening Settings, plans, the theme, help and sign out. */
function AccountMenu(props: { readonly name: string; readonly paid: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const dark = resolvedTheme === "dark";

  useEffect(() => {
    if (!open) {
      return;
    }
    const onDown = (event: globalThis.MouseEvent) => {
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
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-2.5 rounded-lg bg-site-panel p-2 text-left shadow-[0_0_0_1px_var(--site-line)] transition-colors outline-none hover:bg-site-surface focus-visible:ring-2 focus-visible:ring-site-brand"
      >
        <Avatar name={props.name} />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate text-[13.5px] font-medium text-site-strong">{props.name}</span>
          <span className="truncate text-[12px] text-site-weak">Personal account</span>
        </span>
        <ChevronsUpDown className="size-4 text-site-weak" />
      </button>
      {open ? (
        <div
          role="menu"
          className="absolute bottom-full left-0 z-40 mb-2 w-60 rounded-lg bg-site-panel p-1.5 shadow-[0_16px_40px_-12px_rgb(0_0_0/0.35),0_0_0_1px_var(--site-line)] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95"
        >
          <p className="truncate px-2.5 pt-1.5 pb-2 text-[13px] text-site-weak">
            Signed in as <span className="font-medium text-site-strong">{props.name}</span>
          </p>
          <div className="my-1 border-t border-site-line" />
          <Link role="menuitem" href="/profile" className={item} onClick={() => setOpen(false)}>
            <Settings className="size-4" /> Settings
          </Link>
          {props.paid ? (
            <Link role="menuitem" href="/plans" className={item} onClick={() => setOpen(false)}>
              <CreditCard className="size-4" /> Plans and billing
            </Link>
          ) : null}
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
