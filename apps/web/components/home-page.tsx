// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { ArrowRight, FileVideo, Plug, Sparkles, StepBack, StepForward, Upload } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { ProjectGrid, useVideoProjects } from "@/components/project-tiles";
import { DarkWindow, GlowPanel, Speaker } from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { useSession } from "@/lib/session";

/** How many of the newest projects Home shows; Projects lists them all. */
const RECENT = 5;

/** Home: a greeting with the two ways to start, then the newest projects. */
export function HomePage() {
  const session = useSession();
  const library = useVideoProjects(session?.token ?? null);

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
              Recent projects
            </h2>
            {library.state === "ready" ? (
              <Link
                href="/projects"
                className="group inline-flex items-center gap-1 rounded-md text-[14px] text-site-weak transition-colors outline-none hover:text-site-strong focus-visible:ring-2 focus-visible:ring-site-brand"
              >
                {library.projects.length > RECENT
                  ? `View all ${library.projects.length}`
                  : "All projects"}
                <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            ) : null}
          </div>
          <ProjectGrid library={library} limit={RECENT} />
        </section>
      )}
    </main>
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
