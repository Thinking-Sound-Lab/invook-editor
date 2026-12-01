// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { CircleUser, House, Plug, Upload, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { useHydrated } from "@/hooks/use-hydrated";
import { signInIsValid } from "@/lib/api";
import { useSession, writeSession } from "@/lib/session";

type NavItem = { readonly href: string; readonly label: string; readonly icon: LucideIcon };

const nav: readonly NavItem[] = [
  { href: "/dashboard", label: "Home", icon: House },
  { href: "/upload", label: "Upload", icon: Upload },
  { href: "/connect", label: "Connect", icon: Plug },
  { href: "/profile", label: "Profile", icon: CircleUser },
];

/**
 * The signed-in frame. Large screens get a sidebar rail; phones get a bottom
 * tab bar, like an app. Visitors without a session are sent to sign-in and
 * brought back afterwards.
 *
 * `--bottom-nav` is the height the tab bar takes, so a page can fill the rest.
 */
export function AppShell(props: { readonly children: ReactNode }) {
  const hydrated = useHydrated();
  const session = useSession();
  const router = useRouter();
  const pathname = usePathname();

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

  // The editor opens from Home, so Home stays lit there.
  const active = (href: string) =>
    pathname === href ||
    pathname.startsWith(`${href}/`) ||
    (href === "/dashboard" && pathname.startsWith("/edit"));

  // The editor is full screen, like a phone video editor: no rail and no tab bar.
  if (pathname.startsWith("/edit")) {
    return (
      <div className="min-h-svh bg-background text-foreground [--bottom-nav:0px]">
        {hydrated && session ? props.children : <ShellLoading />}
      </div>
    );
  }

  return (
    <div className="min-h-svh bg-background text-foreground [--bottom-nav:calc(4rem+env(safe-area-inset-bottom))] lg:[--bottom-nav:0px]">
      <aside
        aria-label="Main"
        className="fixed inset-y-0 left-0 z-30 hidden w-20 flex-col items-center gap-6 border-r border-sidebar-border bg-sidebar py-4 text-sidebar-foreground lg:flex"
      >
        <Link href="/dashboard" aria-label="Invook home">
          <LogoMark className="size-10 rounded-xl" />
        </Link>
        <nav className="flex flex-col items-center gap-3">
          {nav.map((item) => (
            <RailLink key={item.href} item={item} active={active(item.href)} />
          ))}
        </nav>
        <div className="mt-auto">
          <ThemeToggle />
        </div>
      </aside>

      <div className="pb-(--bottom-nav) lg:pl-20">
        {hydrated && session ? props.children : <ShellLoading />}
      </div>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/80 lg:hidden"
      >
        <ul className="mx-auto grid h-16 max-w-md grid-cols-4">
          {nav.map((item) => (
            <li key={item.href}>
              <TabLink item={item} active={active(item.href)} />
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function RailLink(props: { readonly item: NavItem; readonly active: boolean }) {
  const Icon = props.item.icon;
  return (
    <Link
      href={props.item.href}
      aria-current={props.active ? "page" : undefined}
      className="group flex w-16 flex-col items-center gap-1 text-xs font-medium"
    >
      <span
        className={cn(
          "grid h-8 w-14 place-items-center rounded-full text-muted-foreground transition-colors group-hover:bg-sidebar-accent group-hover:text-sidebar-accent-foreground",
          props.active && "bg-primary/15 text-foreground group-hover:bg-primary/20",
        )}
      >
        <Icon className="size-5" />
      </span>
      <span className={cn("text-muted-foreground", props.active && "text-foreground")}>
        {props.item.label}
      </span>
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
        "flex h-full flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground transition-colors",
        props.active && "text-foreground",
      )}
    >
      <span
        className={cn(
          "grid h-7 w-12 place-items-center rounded-full transition-colors",
          props.active && "bg-primary/15",
        )}
      >
        <Icon className="size-5" />
      </span>
      {props.item.label}
    </Link>
  );
}

function ShellLoading() {
  return (
    <div className="grid min-h-[calc(100svh-var(--bottom-nav))] place-items-center">
      <span className="sr-only">Loading</span>
      <span className="size-6 animate-spin rounded-full border-2 border-muted border-t-primary" />
    </div>
  );
}
