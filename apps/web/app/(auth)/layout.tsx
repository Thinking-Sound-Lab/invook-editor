// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import Link from "next/link";
import type { ReactNode } from "react";
import { AuthArt } from "@/components/auth-art";
import { SiteLogo } from "@/components/site/site-art";
import { REPOSITORY } from "@/components/site/site-links";
import { ThemeToggle } from "@/components/theme-toggle";

/** Sign-in, sign-up and app consent: the form on the left, the editor at work on the right. */
export default function AuthLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="grid min-h-svh bg-site-canvas font-sans text-site-strong lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="flex min-h-svh flex-col px-5 py-4 sm:px-10 sm:py-5">
        <header className="flex h-11 items-center justify-between">
          <Link
            href="/"
            aria-label="Invook home"
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-site-brand"
          >
            <SiteLogo />
          </Link>
          <ThemeToggle className="text-site-normal hover:bg-site-surface hover:text-site-strong" />
        </header>
        <main className="flex flex-1 items-center justify-center py-12">
          <div className="w-full max-w-[380px]">{children}</div>
        </main>
        <footer className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-site-weak">
          <span>© 2026 Invook contributors · Apache-2.0</span>
          <a href={REPOSITORY} className="transition-colors hover:text-site-strong">
            Source on GitHub
          </a>
        </footer>
      </div>
      <aside aria-hidden className="hidden p-3 lg:block">
        <AuthArt />
      </aside>
    </div>
  );
}
