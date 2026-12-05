// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowRight, ChevronRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cn } from "@invook/ui/lib/utils";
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
  const hydrated = useHydrated();
  const session = useSession();
  const signedIn = hydrated && session !== null;

  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 420);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const close = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-50 border-b border-site-line-weak bg-site-canvas/85 backdrop-blur-md">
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
        <div
          id="site-menu"
          hidden={!open}
          className="border-t border-site-line-weak bg-site-canvas lg:hidden"
        >
          <nav aria-label="Sections" className="site-container flex flex-col py-3">
            {SECTIONS.map((section) => (
              <a
                key={section.href}
                href={section.href}
                onClick={() => setOpen(false)}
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
      <AnnouncementBar />
    </>
  );
}

function AnnouncementBar() {
  return (
    <a
      href="#reads"
      className={cn(
        "group block bg-[#171717] text-[13px] text-white/85 transition-colors hover:text-white dark:bg-[#1c1c1c]",
      )}
    >
      <span className="site-container flex h-10 items-center justify-center gap-2.5 text-center">
        <span className="rounded-[4px] bg-[linear-gradient(225deg,#f770e3_0%,#dd41c6_100%)] px-1.5 py-0.5 text-[11px] font-semibold text-white">
          New
        </span>
        <span className="truncate">Retakes are cut too. Invook keeps the take you finished.</span>
        <ArrowRight className="hidden size-3.5 transition-transform group-hover:translate-x-0.5 sm:block" />
      </span>
    </a>
  );
}
