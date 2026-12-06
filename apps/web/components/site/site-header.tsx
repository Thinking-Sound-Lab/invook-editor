// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowRight, ChevronRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { SiteLogo } from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { SECTIONS, START_HREF } from "@/components/site/site-links";
import { ThemeToggle } from "@/components/theme-toggle";
import { useHydrated } from "@/hooks/use-hydrated";
import { useSession } from "@/lib/session";

/** The sticky top bar: logo, sections, and sign in or back into the app. */
export function SiteHeader() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const header = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const hydrated = useHydrated();
  const session = useSession();
  const signedIn = hydrated && session !== null;

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 420);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // While the menu covers the page, keep the page still and out of reach of
  // the keyboard and screen readers, and put the menu away if the window grows
  // wide enough for the sections bar.
  useEffect(() => {
    if (!open) {
      return;
    }
    const root = document.documentElement;
    const { overflow, scrollbarGutter } = root.style;
    // Keep the scrollbar's room so the page does not shift sideways under the lock.
    root.style.scrollbarGutter = "stable";
    root.style.overflow = "hidden";
    const self = header.current;
    const page = [...(self?.parentElement?.children ?? [])].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element !== self && !element.inert,
    );
    for (const element of page) {
      element.inert = true;
    }
    const closeAndRefocus = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    // 64rem is Tailwind's lg, where the menu hides, whatever the browser's font size.
    const wide = window.matchMedia("(min-width: 64rem)");
    const onWide = () => {
      if (!wide.matches) {
        return;
      }
      // The menu and its button hide at this width. The browser may already
      // have dropped focus from them to the body, so check for that too.
      const active = document.activeElement;
      const focusLost =
        !active ||
        active === document.body ||
        active === menuButton.current ||
        document.getElementById("site-menu")?.contains(active);
      setOpen(false);
      if (focusLost) {
        // The bar's own section links take over from the menu.
        self?.querySelector<HTMLElement>('nav[aria-label="Sections"] a')?.focus();
      }
    };
    window.addEventListener("keydown", closeAndRefocus);
    wide.addEventListener("change", onWide);
    return () => {
      root.style.overflow = overflow;
      root.style.scrollbarGutter = scrollbarGutter;
      for (const element of page) {
        element.inert = false;
      }
      window.removeEventListener("keydown", closeAndRefocus);
      wide.removeEventListener("change", onWide);
    };
  }, [open]);

  // Any link in the header, in the bar or the menu, leaves the menu closed.
  const onClick = (event: MouseEvent<HTMLElement>) => {
    if ((event.target as Element).closest("a")) {
      setOpen(false);
    }
  };

  return (
    <header
      ref={header}
      onClick={onClick}
      className="sticky top-0 z-50 border-b border-site-line-weak bg-site-canvas/85 backdrop-blur-md"
    >
      <div className="site-container flex h-16 items-center gap-8">
        <Link
          href="/"
          aria-label="Invook home"
          className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-site-brand"
        >
          <SiteLogo />
        </Link>
        <nav aria-label="Sections" className="hidden items-center gap-1 lg:flex">
          {SECTIONS.map((section) => (
            <a
              key={section.href}
              href={section.href}
              className="rounded-md px-3 py-1.5 text-sm font-medium text-site-normal transition-colors hover:bg-site-surface hover:text-site-strong"
            >
              {section.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle className="hidden text-site-normal hover:bg-site-surface hover:text-site-strong sm:inline-flex" />
          {signedIn ? (
            <SiteButton href="/dashboard" icon={<ArrowRight />}>
              Open app
            </SiteButton>
          ) : (
            <>
              <SiteButton href="/sign-in" variant="secondary" className="hidden sm:inline-flex">
                Sign in
              </SiteButton>
              <SiteButton
                href={START_HREF}
                variant={scrolled ? "brand" : "primary"}
                icon={<ChevronRight />}
                className="max-[380px]:px-3"
              >
                Get started free
              </SiteButton>
            </>
          )}
          <button
            ref={menuButton}
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={() => setOpen((value) => !value)}
            className="-mr-2 grid size-9 place-items-center rounded-md text-site-strong hover:bg-site-surface lg:hidden"
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </button>
        </div>
      </div>
      {/* The menu hangs below the bar and covers the page instead of pushing it down. */}
      <div
        aria-hidden
        hidden={!open}
        onClick={() => {
          setOpen(false);
          menuButton.current?.focus();
        }}
        className="absolute inset-x-0 top-full h-lvh bg-black/40 motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in-0 lg:hidden"
      />
      <div
        id="site-menu"
        hidden={!open}
        className="absolute inset-x-0 top-full max-h-[calc(100svh_-_4rem_-_env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain border-y border-site-line-weak bg-site-canvas shadow-[0_24px_48px_-12px_rgb(0_0_0/0.35)] motion-safe:animate-in motion-safe:duration-200 motion-safe:fade-in-0 motion-safe:slide-in-from-top-2 lg:hidden"
      >
        <nav aria-label="Sections" className="site-container flex flex-col py-3">
          {SECTIONS.map((section) => (
            <a
              key={section.href}
              href={section.href}
              className="border-b border-site-line-weak py-3.5 font-title text-xl tracking-[-0.01em] text-site-strong last:border-b-0"
            >
              {section.label}
            </a>
          ))}
          <div className="flex items-center gap-2 pt-4 pb-2">
            {signedIn ? null : (
              <SiteButton href="/sign-in" variant="secondary" size="lg" className="flex-1">
                Sign in
              </SiteButton>
            )}
            <ThemeToggle className="size-11 text-site-normal shadow-[inset_0_0_0_1px_var(--site-line)] hover:bg-site-surface" />
          </div>
        </nav>
      </div>
    </header>
  );
}
