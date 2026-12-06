// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

"use client";

import { Check, RotateCcw, StepBack, StepForward } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";
import { DarkWindow, GlowPanel, Speaker, Waveform } from "@/components/site/site-art";

type Feature = {
  readonly title: string;
  readonly body: string;
  readonly glow: "violet" | "amber" | "rose" | "blue" | "green" | "night";
  readonly media: () => ReactNode;
};

const FEATURES: readonly Feature[] = [
  {
    title: "Silences",
    body: "Gaps longer than a breath come out, with a little air kept on each side so no word sounds clipped.",
    glow: "violet",
    media: SilenceMedia,
  },
  {
    title: "Filler words",
    body: "Every um, uh and er is found from the word timings and cut on the word's own edges.",
    glow: "amber",
    media: FillerMedia,
  },
  {
    title: "Retakes",
    body: "Said a line twice? A language model reads the transcript and keeps the take you finished.",
    glow: "rose",
    media: RetakeMedia,
  },
  {
    title: "Frame-accurate trims",
    body: "Drag an edge, or nudge it one frame at a time on the video's own frame grid.",
    glow: "blue",
    media: TrimMedia,
  },
  {
    title: "Restore any cut",
    body: "Cut parts stay on the timeline as thin red marks. Tap one to see what it held and put it back.",
    glow: "green",
    media: RestoreMedia,
  },
  {
    title: "Several takes, one video",
    body: "Upload every take. They play in order and cut together, and any piece can move earlier or later.",
    glow: "night",
    media: TakesMedia,
  },
];

const ADVANCE_MS = 6500;

/** A list of what the editor does; choosing one shows it at work beside the list. */
export function FeatureTabs() {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (!auto || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }
    const timer = window.setTimeout(
      () => setActive((index) => (index + 1) % FEATURES.length),
      ADVANCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [active, auto, paused]);

  const feature = FEATURES[active]!;
  return (
    <div
      className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:gap-16"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div className="flex flex-col gap-8">
        <div className="flex flex-col gap-4">
          <h2 className="title-md text-site-strong">
            <span className="block text-site-normal">AI makes the cut,</span> you make the call
          </h2>
          <p className="text-lead max-w-[22rem] text-site-normal">
            The rough cut is a starting point, not a verdict. Every decision stays on the timeline
            for you to change.
          </p>
        </div>
        <div
          role="tablist"
          aria-label="What the editor does"
          aria-orientation="vertical"
          className="flex flex-col"
        >
          {FEATURES.map((item, index) => {
            const selected = index === active;
            return (
              <button
                key={item.title}
                type="button"
                role="tab"
                id={`feature-tab-${index}`}
                aria-selected={selected}
                aria-controls="feature-panel"
                onClick={() => {
                  setActive(index);
                  setAuto(false);
                }}
                className={cn(
                  "group relative border-b border-site-line py-3.5 pl-5 text-left outline-none last:border-b-0 focus-visible:bg-site-surface",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "absolute top-3 bottom-3 left-0 w-[2px] rounded-full transition-colors",
                    selected ? "bg-site-brand" : "bg-site-line group-hover:bg-site-line-strong",
                  )}
                />
                <span
                  className={cn(
                    "block text-[16px] font-medium transition-colors",
                    selected ? "text-site-strong" : "text-site-weak group-hover:text-site-strong",
                  )}
                >
                  {item.title}
                </span>
                <span
                  className={cn(
                    "grid transition-[grid-template-rows,opacity] duration-300 motion-reduce:transition-none",
                    selected ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
                  )}
                >
                  <span className="overflow-hidden">
                    <span className="block pt-1.5 text-[15px] leading-relaxed text-site-normal">
                      {item.body}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div
        id="feature-panel"
        role="tabpanel"
        aria-labelledby={`feature-tab-${active}`}
        className="lg:sticky lg:top-24 lg:self-start"
      >
        <GlowPanel
          key={feature.title}
          glow={feature.glow}
          className="grid min-h-[340px] grid-cols-1 place-items-center px-5 py-10 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-500 sm:aspect-[4/3] sm:min-h-0 sm:p-10"
        >
          <feature.media />
        </GlowPanel>
      </div>
    </div>
  );
}

function SilenceMedia() {
  return (
    <DarkWindow className="w-full max-w-md p-5">
      <MediaLabel>Before</MediaLabel>
      <div className="mt-2 flex h-10 items-center gap-1">
        {[34, 12, 26, 16, 30, 9, 22].map((width, index) =>
          index % 2 === 1 ? (
            <span
              key={index}
              className="h-full rounded-[3px] bg-[#f0475c]/25 ring-1 ring-[#f0475c]/60 ring-inset"
              style={{ flexGrow: width }}
            />
          ) : (
            <Waveform key={index} bars={width} seed={index + 1} className="h-full text-white/75" />
          ),
        )}
      </div>
      <MediaLabel className="mt-5">After</MediaLabel>
      <div className="mt-2 flex h-10 w-[70%] items-center gap-0.5">
        {[34, 26, 30, 22].map((width, index) => (
          <Waveform
            key={index}
            bars={width}
            seed={index * 2 + 1}
            className="h-full text-[#7dd3c0]"
          />
        ))}
      </div>
      <p className="mt-5 text-[12px] text-white/50">3 pauses removed · 2.6 s shorter</p>
    </DarkWindow>
  );
}

function FillerMedia() {
  return (
    <DarkWindow className="w-full max-w-md p-5 text-[15px] leading-loose">
      <MediaLabel>Transcript</MediaLabel>
      <p className="mt-2 text-white/85">
        Okay <Struck>um</Struck> so this camera is <Struck>uh</Struck> honestly the best thing I
        bought this year, <Struck>like</Struck> by far.
      </p>
      <div className="mt-4 flex flex-wrap gap-1.5">
        {["um × 6", "uh × 4", "er × 2"].map((chip) => (
          <span
            key={chip}
            className="rounded bg-[#f7b14b]/15 px-2 py-0.5 text-[11px] text-[#f8c77a]"
          >
            {chip}
          </span>
        ))}
      </div>
    </DarkWindow>
  );
}

function RetakeMedia() {
  return (
    <DarkWindow className="flex w-full max-w-md flex-col gap-3 p-5 text-[14.5px] leading-relaxed">
      <MediaLabel>Same line, said twice</MediaLabel>
      <div className="rounded-md bg-white/[0.04] p-3 ring-1 ring-white/[0.06]">
        <span className="mb-1 inline-block rounded bg-[#f06ad8]/15 px-1.5 text-[10px] font-medium text-[#f59be6]">
          Retake · cut
        </span>
        <p className="text-white/35 line-through decoration-[#f0475c]/80">
          The reason most people quit is they— the reason most
        </p>
      </div>
      <div className="rounded-md bg-white/[0.06] p-3 ring-1 ring-[#7dd3c0]/30">
        <span className="mb-1 inline-flex items-center gap-1 rounded bg-[#7dd3c0]/15 px-1.5 text-[10px] font-medium text-[#9be3d2]">
          <Check className="size-3" /> Kept
        </span>
        <p className="text-white/90">
          The reason most people quit is that they edit while they record.
        </p>
      </div>
    </DarkWindow>
  );
}

function TrimMedia() {
  return (
    <DarkWindow className="w-full max-w-md p-5">
      <div className="flex items-center justify-between">
        <MediaLabel>Start of piece 4</MediaLabel>
        <span className="font-mono text-[12px] text-white/80 tabular-nums">1:07.23</span>
      </div>
      <div className="relative mt-4 flex h-16 items-stretch">
        <div className="w-[22%] rounded-l-[4px] bg-white/[0.05]" />
        <div className="relative flex-1 overflow-hidden rounded-r-[4px] ring-2 ring-white">
          <div className="flex h-full">
            {Array.from({ length: 8 }, (_, index) => (
              <Speaker
                key={index}
                look={2}
                className="aspect-[9/16] h-full w-auto shrink-0 border-r border-black/40"
              />
            ))}
          </div>
        </div>
        <span className="absolute inset-y-0 left-[22%] w-2.5 -translate-x-full rounded-l-[4px] bg-white" />
      </div>
      <div className="mt-2 flex justify-between">
        {Array.from({ length: 25 }, (_, index) => (
          <span
            key={index}
            className={cn("w-px bg-white/25", index % 5 === 0 ? "h-2.5" : "h-1.5")}
          />
        ))}
      </div>
      <div className="mt-4 flex gap-2">
        <Key icon={<StepBack className="size-3.5" />}>−1 frame</Key>
        <Key icon={<StepForward className="size-3.5" />}>+1 frame</Key>
        <span className="ml-auto self-center text-[11px] text-white/45">Shift for 10</span>
      </div>
    </DarkWindow>
  );
}

function RestoreMedia() {
  return (
    <DarkWindow className="w-full max-w-md p-5">
      <MediaLabel>Timeline</MediaLabel>
      <div className="relative mt-16 flex h-12 items-stretch gap-1.5">
        <div className="flex-[3] rounded-[4px] bg-white/[0.1]" />
        <div className="relative w-2.5 rounded-[3px] bg-[#f0475c] ring-2 ring-white">
          <div className="absolute bottom-full left-1/2 mb-3 w-56 -translate-x-1/2 rounded-md bg-[#1d1d21] p-3 text-left shadow-xl ring-1 ring-white/10">
            <p className="text-[12px] text-white/55">Retake</p>
            <p className="mt-0.5 text-[13px] text-white/90">“So the one thing I—”</p>
            <span className="mt-2.5 inline-flex items-center gap-1.5 rounded bg-white px-2 py-1 text-[12px] font-medium text-[#111]">
              <RotateCcw className="size-3" /> Restore
            </span>
          </div>
        </div>
        <div className="flex-[2] rounded-[4px] bg-white/[0.1]" />
        <div className="w-2.5 rounded-[3px] bg-[#f0475c]/70" />
        <div className="flex-[2] rounded-[4px] bg-white/[0.1]" />
      </div>
    </DarkWindow>
  );
}

function TakesMedia() {
  const takes = [
    { name: "take-1.mov", width: 3, look: 0 },
    { name: "take-2.mov", width: 2, look: 0 },
    { name: "take-3.mov", width: 4, look: 0 },
  ];
  return (
    <DarkWindow className="w-full max-w-md p-5">
      <MediaLabel>One video from three takes</MediaLabel>
      <div className="mt-4 flex h-14 gap-1.5">
        {takes.map((take, index) => (
          <div
            key={take.name}
            className="relative basis-0 overflow-hidden rounded-[4px] ring-1 ring-white/10"
            style={{ flexGrow: take.width }}
          >
            <div className="flex h-full">
              {Array.from({ length: 6 }, (_, tile) => (
                <Speaker
                  key={tile}
                  look={take.look}
                  className="aspect-[9/16] h-full w-auto shrink-0 border-r border-black/40"
                />
              ))}
            </div>
            <span className="absolute top-1 left-1 grid size-4 place-items-center rounded-full bg-white text-[10px] font-semibold text-[#111]">
              {index + 1}
            </span>
          </div>
        ))}
      </div>
      <ul className="mt-4 flex flex-col gap-1.5 text-[12px] text-white/60">
        {takes.map((take) => (
          <li key={take.name} className="flex items-center gap-2">
            <Check className="size-3.5 text-[#7dd3c0]" />
            {take.name}
          </li>
        ))}
      </ul>
    </DarkWindow>
  );
}

function MediaLabel(props: { readonly className?: string; readonly children: string }) {
  return (
    <p
      className={cn(
        "text-[11px] font-medium tracking-wide text-white/45 uppercase",
        props.className,
      )}
    >
      {props.children}
    </p>
  );
}

function Struck(props: { readonly children: string }) {
  return (
    <span className="rounded bg-[#f7b14b]/10 px-1 text-white/35 line-through decoration-[#f0475c]/80">
      {props.children}
    </span>
  );
}

function Key(props: { readonly icon: ReactNode; readonly children: string }) {
  return (
    <span className="flex items-center gap-1.5 rounded-md bg-white/[0.08] px-2.5 py-1.5 text-[12px] text-white/85 ring-1 ring-white/10">
      {props.icon}
      {props.children}
    </span>
  );
}
