// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Play, Plus } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { GLOW_NAMES, GlowPanel, Waveform } from "@/components/site/site-art";
import { listVideoProjects, type VideoProject } from "@/lib/api";
import { formatDuration, projectHref, projectSeed } from "@/lib/projects";

export type Library =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "ready"; readonly projects: readonly VideoProject[] };

/** The person's projects, newest first. */
export function useVideoProjects(token: string | null): Library {
  const [library, setLibrary] = useState<Library>({ state: "loading" });

  useEffect(() => {
    if (!token) {
      return;
    }
    let cancel = false;
    setLibrary({ state: "loading" });
    listVideoProjects(token)
      .then((projects) => {
        if (!cancel) {
          setLibrary({ state: "ready", projects });
        }
      })
      .catch(() => {
        if (!cancel) {
          setLibrary({ state: "failed" });
        }
      });
    return () => {
      cancel = true;
    };
  }, [token]);

  return library;
}

/** A tile to start a new video, then the projects as tiles. `limit` keeps the newest few. */
export function ProjectGrid(props: { readonly library: Library; readonly limit?: number }) {
  const { library, limit } = props;
  if (library.state === "failed") {
    return (
      <p className="rounded-lg bg-destructive/5 p-4 text-[14px] text-destructive ring-1 ring-destructive/25">
        Your projects could not be loaded. Check that the API is running, then reload.
      </p>
    );
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
      <li>
        <NewVideoTile />
      </li>
      {library.state === "loading"
        ? [0, 1].map((key) => (
            <li key={key} aria-hidden>
              <div className="flex flex-col overflow-hidden rounded-lg ring-1 ring-site-line">
                <div className="aspect-video animate-pulse bg-site-surface" />
                <div className="flex flex-col gap-2 p-3.5">
                  <span className="h-4 w-2/3 animate-pulse rounded bg-site-surface" />
                  <span className="h-3 w-1/3 animate-pulse rounded bg-site-surface" />
                </div>
              </div>
            </li>
          ))
        : (limit === undefined ? library.projects : library.projects.slice(0, limit)).map(
            (project) => (
              <li key={project.projectId}>
                <ProjectTile project={project} />
              </li>
            ),
          )}
    </ul>
  );
}

function NewVideoTile() {
  return (
    <Link
      href="/upload"
      className="group flex h-full min-h-[220px] flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-black/15 p-6 text-center transition-colors outline-none hover:border-site-brand hover:bg-site-brand-weak/40 focus-visible:ring-2 focus-visible:ring-site-brand dark:border-white/15"
    >
      <span className="grid size-10 place-items-center rounded-md bg-site-inverted text-site-on-inverted transition-transform group-hover:scale-105">
        <Plus className="size-5" />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-[15px] font-medium text-site-strong">New video</span>
        <span className="text-[13px] text-site-weak">Upload one take or several</span>
      </span>
    </Link>
  );
}

function ProjectTile(props: { readonly project: VideoProject }) {
  const { project } = props;
  const seed = projectSeed(project.projectId);
  return (
    <Link
      href={projectHref(project)}
      className="group flex h-full flex-col overflow-hidden rounded-lg bg-site-panel shadow-[0_0_0_1px_var(--site-line)] transition-shadow outline-none hover:shadow-[0_0_0_1px_var(--site-line-strong),0_12px_32px_-16px_rgb(0_0_0/0.3)] focus-visible:ring-2 focus-visible:ring-site-brand"
    >
      <GlowPanel
        glow={GLOW_NAMES[seed % GLOW_NAMES.length]!}
        className="relative aspect-video rounded-none"
      >
        <Waveform
          bars={72}
          seed={(seed % 97) + 1}
          className="absolute inset-x-8 top-1/2 h-14 -translate-y-1/2 text-white/80"
        />
        <span className="absolute top-2.5 left-2.5 rounded-[4px] bg-white px-1.5 py-0.5 text-[11.5px] font-medium text-[#171717]">
          {project.takes === 0
            ? "No video yet"
            : project.takes === 1
              ? "1 take"
              : `${project.takes} takes`}
        </span>
        {project.takes > 0 && project.recordedSeconds !== null ? (
          <span className="absolute right-2.5 bottom-2.5 rounded-[4px] bg-black/50 px-1.5 py-0.5 font-mono text-[11px] text-white backdrop-blur-sm">
            {formatDuration(project.recordedSeconds)}
          </span>
        ) : null}
        <span className="absolute inset-0 grid place-items-center bg-black/25 opacity-0 transition-opacity group-hover:opacity-100">
          <span className="grid size-11 place-items-center rounded-full bg-white text-[#171717] shadow-lg">
            <Play className="size-4 translate-x-px fill-current" />
          </span>
        </span>
      </GlowPanel>
      <div className="flex flex-1 items-center gap-3 p-3.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-medium text-site-strong" title={project.name}>
            {project.name}
          </span>
          <span className="text-[13px] text-site-weak">
            {project.takes > 0 ? "Open in the editor" : "Add a take to start"}
          </span>
        </div>
        {project.exports > 0 ? (
          <span className="shrink-0 rounded-[4px] bg-site-brand-weak px-1.5 py-0.5 text-[11.5px] font-medium text-site-brand-strong">
            {project.exports === 1 ? "Exported" : `Exported ×${project.exports}`}
          </span>
        ) : null}
      </div>
    </Link>
  );
}
