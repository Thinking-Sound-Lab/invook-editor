// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { FileVideo, Play, Plug, Plus, Sparkles, StepBack, StepForward, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { DarkWindow, GLOW_NAMES, GlowPanel, Speaker, Waveform } from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { listVideoProjects, type VideoProject } from "@/lib/api";
import { formatDuration, projectHref, projectSeed } from "@/lib/projects";
import { useSession } from "@/lib/session";

type Library =
  | { readonly state: "loading" }
  | { readonly state: "failed" }
  | { readonly state: "ready"; readonly projects: readonly VideoProject[] };

/** Home: a greeting with the two ways to start, then the person's videos. */
export function HomePage() {
  const session = useSession();
  const token = session?.token ?? null;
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

  const firstName = session?.displayName.trim().split(/\s+/)[0] ?? "";
  const empty = library.state === "ready" && library.projects.length === 0;
  return (
    <main className="flex flex-col">
      <section className="flex flex-col gap-5 px-5 pt-10 pb-10 sm:px-8 md:px-12 md:pt-16 md:pb-12">
        <h1 className="max-w-3xl font-title text-[30px] leading-[1.1] tracking-[-0.025em] text-balance text-site-strong md:text-[40px]">
          Hey {firstName || "there"},{" "}
          <span className="text-site-brand">ready for a rough cut?</span>
        </h1>
        <p className="max-w-[40rem] text-[16px] leading-relaxed text-site-normal md:text-[17px]">
          Upload one take or several. Invook cuts the silences, filler words and retakes, and you
          finish the cut on the timeline.
        </p>
        <div className="flex flex-wrap gap-2.5 pt-1">
          <SiteButton href="/upload" variant="brand" lead={<Upload />}>
            New video
          </SiteButton>
          <SiteButton href="/connect" variant="secondary" lead={<Plug />}>
            Connect your AI
          </SiteButton>
        </div>
      </section>

      {empty ? (
        <StartBand />
      ) : (
        <section className="flex flex-col gap-5 border-t border-site-line px-5 py-8 sm:px-8 md:px-12 md:py-10">
          <div className="flex items-baseline justify-between gap-4">
            <h2 className="font-title text-[22px] tracking-[-0.015em] text-site-strong">
              Your videos
            </h2>
            {library.state === "ready" ? (
              <span className="text-[14px] text-site-weak">
                {library.projects.length === 1 ? "1 video" : `${library.projects.length} videos`}
              </span>
            ) : null}
          </div>
          {library.state === "failed" ? (
            <p className="rounded-lg bg-destructive/5 p-4 text-[14px] text-destructive ring-1 ring-destructive/25">
              Your videos could not be loaded. Check that the API is running, then reload.
            </p>
          ) : (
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
                : library.projects.map((project) => (
                    <li key={project.projectId}>
                      <ProjectTile project={project} />
                    </li>
                  ))}
            </ul>
          )}
        </section>
      )}
    </main>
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
        {project.recordedSeconds !== null ? (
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

/** The first visit: three cards on a band of colour, the way a rough cut gets made. */
function StartBand() {
  return (
    <section className="border-t border-site-line bg-[linear-gradient(135deg,#e8eeff_0%,#f6ecfb_100%)] px-3 py-3 sm:px-4 sm:py-4 dark:bg-[linear-gradient(135deg,#17233f_0%,#2a1630_100%)]">
      <ul className="grid gap-3 md:grid-cols-3 md:gap-4">
        <StartCard
          step="1"
          title="Drop in your takes"
          body="Upload one video or several from your phone or camera. They line up in name order."
          glow="violet"
        >
          <DarkWindow className="w-full p-4">
            {["take-1.mov", "take-2.mov", "take-3.mov"].map((name, index) => (
              <div key={name} className="flex flex-col gap-1.5 py-1.5">
                <span className="flex items-center gap-2 text-[11.5px] text-white/75">
                  <FileVideo className="size-3.5 text-white/50" />
                  {name}
                </span>
                <span className="h-1 overflow-hidden rounded-full bg-white/10">
                  <span
                    className={cn(
                      "block h-full rounded-full",
                      index < 2 ? "w-full bg-[#7dd3c0]" : "w-3/5 bg-[#f06ad8]",
                    )}
                  />
                </span>
              </div>
            ))}
          </DarkWindow>
        </StartCard>
        <StartCard
          step="2"
          title="Get the rough cut"
          body="Silences, filler words and retakes come out in one pass. Every cut can be put back."
          glow="amber"
        >
          <DarkWindow className="w-full p-4 text-[12.5px] leading-relaxed">
            <p className="flex items-center gap-1.5 text-[12px] font-medium">
              <Sparkles className="size-3.5 text-[#f06ad8]" /> Rough cut
            </p>
            <p className="mt-2 text-white/80">
              <span className="text-white/30 line-through decoration-[#f0475c]">um</span> Today I
              want to show you how I film{" "}
              <span className="rounded bg-white/10 px-1 text-[10px] text-white/55">1.8 s</span> in
              one take.
            </p>
            <p className="mt-2.5 font-title text-[20px] leading-none">
              12:48 <span className="text-white/40">→</span> 7:52
            </p>
          </DarkWindow>
        </StartCard>
        <StartCard
          step="3"
          title="Fix it by eye, then export"
          body="Trim a frame at a time, restore what you miss, and export in the shape you shot."
          glow="blue"
        >
          <DarkWindow className="flex w-full items-center gap-3 p-4">
            <div className="aspect-[9/16] h-20 overflow-hidden rounded-[4px] ring-1 ring-white/10">
              <Speaker look={0} className="size-full" />
            </div>
            <div className="flex flex-1 flex-col gap-2">
              <span className="flex gap-1.5">
                <Key>
                  <StepBack className="size-3" />
                </Key>
                <Key>
                  <StepForward className="size-3" />
                </Key>
              </span>
              <span className="h-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full w-[72%] rounded-full bg-[linear-gradient(90deg,#dd41c6,#f770e3)]" />
              </span>
              <span className="text-[10.5px] text-white/50">Exporting · 1080 × 1920</span>
            </div>
          </DarkWindow>
        </StartCard>
      </ul>
    </section>
  );
}

function StartCard(props: {
  readonly step: string;
  readonly title: string;
  readonly body: string;
  readonly glow: "violet" | "amber" | "blue";
  readonly children: ReactNode;
}) {
  return (
    <li className="flex flex-col overflow-hidden rounded-lg bg-site-panel shadow-[0_0_0_1px_var(--site-line),0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="flex flex-col gap-2 p-6 md:p-7">
        <span className="font-mono text-[12px] text-site-weak">0{props.step}</span>
        <h3 className="font-title text-[20px] tracking-[-0.015em] text-site-strong">
          {props.title}
        </h3>
        <p className="text-[14.5px] leading-relaxed text-site-normal">{props.body}</p>
      </div>
      <GlowPanel
        glow={props.glow}
        className="mx-3 mb-3 grid min-h-[200px] flex-1 place-items-center rounded-md p-5"
      >
        {props.children}
      </GlowPanel>
    </li>
  );
}

function Key(props: { readonly children: ReactNode }) {
  return (
    <span className="grid size-6 place-items-center rounded bg-white/10 text-white/80 ring-1 ring-white/10">
      {props.children}
    </span>
  );
}
