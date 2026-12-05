// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import {
  CornerDownLeft,
  Film,
  Folder,
  House,
  Plug,
  Search,
  Settings,
  Upload,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { cn } from "@invook/ui/lib/utils";
import { listVideoProjects, type VideoProject } from "@/lib/api";
import { projectHref, projectSummary } from "@/lib/projects";

type Item = {
  readonly key: string;
  readonly group: "Go to" | "Projects";
  readonly label: string;
  readonly hint?: string;
  readonly href: string;
  readonly icon: LucideIcon;
};

const PAGES: readonly Item[] = [
  { key: "home", group: "Go to", label: "Home", href: "/dashboard", icon: House },
  { key: "projects", group: "Go to", label: "Projects", href: "/projects", icon: Folder },
  { key: "new", group: "Go to", label: "New video", href: "/upload", icon: Upload },
  { key: "connect", group: "Go to", label: "Connect your AI", href: "/connect", icon: Plug },
  { key: "settings", group: "Go to", label: "Settings", href: "/profile", icon: Settings },
];

/**
 * Search the app with ⌘K: pages, and the person's projects by name. The arrow
 * keys move, Enter opens, Escape closes.
 */
export function CommandPalette(props: {
  readonly open: boolean;
  readonly token: string;
  readonly onClose: () => void;
}) {
  const router = useRouter();
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [videos, setVideos] = useState<readonly VideoProject[]>([]);

  useEffect(() => {
    if (!props.open) {
      return;
    }
    setQuery("");
    setActive(0);
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    let cancel = false;
    listVideoProjects(props.token)
      .then((projects) => !cancel && setVideos(projects))
      .catch(() => !cancel && setVideos([]));
    return () => {
      cancel = true;
      previous?.focus();
    };
  }, [props.open, props.token]);

  const items = useMemo(() => {
    const words = query.trim().toLowerCase();
    const all: Item[] = [
      ...PAGES,
      ...videos.map((video) => ({
        key: video.projectId,
        group: "Projects" as const,
        label: video.name,
        hint: projectSummary(video),
        href: projectHref(video),
        icon: Film,
      })),
    ];
    return words ? all.filter((item) => item.label.toLowerCase().includes(words)) : all;
  }, [query, videos]);

  if (!props.open) {
    return null;
  }

  const go = (item: Item | undefined) => {
    if (item) {
      props.onClose();
      router.push(item.href);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/40 px-4 pt-[12vh] backdrop-blur-[2px] motion-safe:animate-in motion-safe:fade-in-0"
      onMouseDown={(event) => event.target === event.currentTarget && props.onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="w-full max-w-lg overflow-hidden rounded-xl bg-site-panel text-site-strong shadow-[0_24px_64px_-16px_rgb(0_0_0/0.45)] ring-1 ring-site-line motion-safe:animate-in motion-safe:zoom-in-95"
      >
        <div className="flex items-center gap-2.5 border-b border-site-line px-4">
          <Search className="size-4 text-site-weak" />
          <input
            ref={input}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={items[active] ? `${listId}-${items[active].key}` : undefined}
            value={query}
            placeholder="Search projects and pages…"
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-site-weak"
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                props.onClose();
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((index) => Math.min(items.length - 1, index + 1));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((index) => Math.max(0, index - 1));
              } else if (event.key === "Enter") {
                event.preventDefault();
                go(items[active]);
              }
            }}
          />
          <kbd className="rounded border border-site-line px-1.5 py-0.5 font-sans text-[11px] text-site-weak">
            Esc
          </kbd>
        </div>
        <ul
          id={listId}
          role="listbox"
          aria-label="Results"
          className="max-h-[50vh] overflow-y-auto p-1.5"
        >
          {items.length === 0 ? (
            <li className="px-3 py-8 text-center text-[14px] text-site-weak">
              Nothing matches “{query}”.
            </li>
          ) : (
            items.map((item, index) => (
              <li key={item.key} role="presentation">
                {index === 0 || items[index - 1]?.group !== item.group ? (
                  <p className="px-2.5 pt-2.5 pb-1.5 text-[11px] font-medium tracking-wide text-site-weak uppercase">
                    {item.group}
                  </p>
                ) : null}
                <div
                  id={`${listId}-${item.key}`}
                  role="option"
                  aria-selected={index === active}
                  onMouseMove={() => setActive(index)}
                  onClick={() => go(item)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-md px-2.5 py-2 text-[14px]",
                    index === active ? "bg-site-surface text-site-strong" : "text-site-normal",
                  )}
                >
                  <item.icon className="size-4 shrink-0 text-site-weak" />
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.hint ? (
                    <span className="shrink-0 text-[12px] text-site-weak">{item.hint}</span>
                  ) : null}
                  {index === active ? (
                    <CornerDownLeft className="size-3.5 shrink-0 text-site-weak" />
                  ) : null}
                </div>
              </li>
            ))
          )}
        </ul>
      </div>
    </div>
  );
}
