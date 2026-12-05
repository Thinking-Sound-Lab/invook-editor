// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { CodeXml } from "lucide-react";
import Link from "next/link";
import { SiteLogo } from "@/components/site/site-art";
import { CONNECT_HREF, REPOSITORY, START_HREF } from "@/components/site/site-links";

const COLUMNS: readonly { title: string; links: readonly { label: string; href: string }[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Editor", href: START_HREF },
      { label: "How it works", href: "#how" },
      { label: "Retakes", href: "#reads" },
      { label: "Questions", href: "#faq" },
    ],
  },
  {
    title: "Developers",
    links: [
      { label: "MCP server", href: CONNECT_HREF },
      { label: "Command line", href: `${REPOSITORY}#readme` },
      { label: "Source code", href: REPOSITORY },
      { label: "Decisions", href: `${REPOSITORY}/tree/main/docs/adr` },
    ],
  },
  {
    title: "Project",
    links: [
      { label: "Licence", href: `${REPOSITORY}/blob/main/LICENSE` },
      { label: "Contributing", href: `${REPOSITORY}/blob/main/CONTRIBUTING.md` },
      { label: "Security", href: `${REPOSITORY}/blob/main/SECURITY.md` },
      { label: "Code of conduct", href: `${REPOSITORY}/blob/main/CODE_OF_CONDUCT.md` },
    ],
  },
  {
    title: "Account",
    links: [
      { label: "Sign in", href: "/sign-in" },
      { label: "Get started", href: START_HREF },
    ],
  },
];

/** Always dark, whatever the page's theme. */
export function SiteFooter() {
  return (
    <footer className="dark bg-site-canvas text-site-normal">
      <div className="site-container">
        <div className="flex items-center justify-between border-b border-site-line py-10">
          <SiteLogo />
          <a
            href={REPOSITORY}
            aria-label="Invook on GitHub"
            className="grid size-9 place-items-center rounded-md text-site-weak transition-colors hover:bg-site-surface hover:text-site-strong"
          >
            <CodeXml className="size-5" />
          </a>
        </div>
        <nav
          aria-label="Footer"
          className="grid grid-cols-2 gap-x-6 gap-y-10 py-12 sm:grid-cols-4 lg:max-w-4xl"
        >
          {COLUMNS.map((column) => (
            <div key={column.title} className="flex flex-col gap-3.5">
              <p className="text-[14px] font-medium text-site-strong">{column.title}</p>
              <ul className="flex flex-col gap-2.5">
                {column.links.map((link) => (
                  <li key={link.label}>
                    {link.href.startsWith("/") ? (
                      <Link
                        href={link.href}
                        className="text-[14px] transition-colors hover:text-site-strong"
                      >
                        {link.label}
                      </Link>
                    ) : (
                      <a
                        href={link.href}
                        className="text-[14px] transition-colors hover:text-site-strong"
                      >
                        {link.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <div className="flex flex-col gap-2 border-t border-site-line py-8 text-[13px] text-site-weak sm:flex-row sm:items-center sm:justify-between">
          <span>© 2026 Invook contributors. Apache-2.0.</span>
          <span>Made for people who talk to camera.</span>
        </div>
      </div>
      <div aria-hidden className="overflow-hidden">
        <p className="site-container -mb-[0.22em] font-title text-[23vw] leading-[0.8] tracking-[-0.05em] text-white/[0.04] select-none lg:text-[300px]">
          Invook
        </p>
      </div>
    </footer>
  );
}
