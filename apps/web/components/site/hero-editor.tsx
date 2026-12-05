// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  ArrowLeftRight,
  ChevronDown,
  Play,
  Redo2,
  RotateCcw,
  Sparkles,
  StepBack,
  StepForward,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import { useId } from "react";
import { cn } from "@invook/ui/lib/utils";
import { Speaker, SpeakerShapes, Waveform } from "@/components/site/site-art";

/** The kept pieces on the demo timeline, each followed by the part the rough cut took out. */
const PIECES: readonly { width: number; cut: string; seed: number }[] = [
  { width: 188, cut: "um", seed: 1 },
  { width: 262, cut: "Retake", seed: 2 },
  { width: 150, cut: "1.4 s", seed: 3 },
  { width: 228, cut: "uh", seed: 4 },
  { width: 172, cut: "0.9 s", seed: 5 },
  { width: 214, cut: "Retake", seed: 6 },
];

const TILE_WIDTH = 30;
const TILE_HEIGHT = 54;

/**
 * The editor as it looks after a rough cut: the 9:16 preview, what was taken
 * out, the words, and the timeline sliding under a fixed playhead. Drawn, not
 * a recording, so it stays sharp and light.
 */
export function HeroEditor() {
  const tile = useId();
  return (
    <div className="relative">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-6 -top-8 bottom-8 -z-10 opacity-70 blur-3xl md:-inset-x-12"
        style={{
          backgroundImage:
            "radial-gradient(40% 60% at 18% 30%, rgb(247 112 227 / 0.55), transparent 70%), radial-gradient(40% 60% at 85% 70%, rgb(96 140 255 / 0.5), transparent 70%)",
        }}
      />
      <div className="rounded-[14px] bg-site-raised/70 p-1.5 shadow-[0_40px_80px_-30px_rgb(20_10_40/0.45),0_0_0_1px_var(--site-line)] backdrop-blur">
        <div
          role="img"
          aria-label="The Invook editor after a rough cut: a vertical preview, a summary of the pauses, filler words and retakes removed, the transcript, and a timeline with red marks where parts were cut."
          className="overflow-hidden rounded-[9px] bg-[#0b0b0d] font-body text-white select-none"
        >
          <svg aria-hidden width="0" height="0" className="absolute">
            <defs>
              <pattern
                id={tile}
                width={TILE_WIDTH + 1}
                height={TILE_HEIGHT}
                patternUnits="userSpaceOnUse"
              >
                <svg
                  viewBox="0 0 90 160"
                  width={TILE_WIDTH}
                  height={TILE_HEIGHT}
                  preserveAspectRatio="xMidYMid slice"
                >
                  <SpeakerShapes look={0} />
                </svg>
              </pattern>
            </defs>
          </svg>
          <TopBar />
          <div className="grid items-center gap-6 px-4 pt-4 pb-3 md:px-6 lg:grid-cols-[1fr_auto_1fr] lg:gap-8 lg:pt-6">
            <CutSummary className="hidden lg:flex" />
            <Preview />
            <Transcript className="hidden lg:flex" />
          </div>
          <Controls />
          <Timeline tile={tile} />
          <Toolbar />
        </div>
      </div>
    </div>
  );
}

function TopBar() {
  return (
    <div className="flex h-12 items-center gap-3 border-b border-white/[0.06] px-3 md:px-4">
      <span className="grid size-7 place-items-center rounded-full bg-white/[0.07] text-white/70">
        <X className="size-3.5" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col items-center leading-tight">
        <span className="truncate text-[13px] font-medium">Launch video</span>
        <span className="text-[11px] text-white/45">3 takes · 7:52</span>
      </div>
      <span className="hidden items-center gap-1 rounded-md bg-white/[0.07] px-2 py-1 text-[11px] text-white/75 sm:flex">
        1080p <ChevronDown className="size-3" />
      </span>
      <span className="rounded-md bg-[linear-gradient(225deg,#f770e3_0%,#dd41c6_100%)] px-2.5 py-1 text-[12px] font-medium">
        Export
      </span>
    </div>
  );
}

function CutSummary(props: { readonly className?: string }) {
  const rows = [
    { label: "Pauses", count: 23, dot: "bg-white/60" },
    { label: "Filler words", count: 14, dot: "bg-[#f7b14b]" },
    { label: "Retakes", count: 3, dot: "bg-[#f06ad8]" },
  ];
  return (
    <div
      className={cn(
        "w-full max-w-[260px] flex-col gap-4 justify-self-end rounded-lg bg-white/[0.04] p-4 ring-1 ring-white/[0.07]",
        props.className,
      )}
    >
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[13px] font-medium">
          <Sparkles className="size-3.5 text-[#f06ad8]" />
          Rough cut
        </span>
        <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
          Done
        </span>
      </div>
      <ul className="flex flex-col gap-2.5">
        {rows.map((row) => (
          <li key={row.label} className="flex items-center gap-2 text-[12px] text-white/70">
            <span className={cn("size-1.5 rounded-full", row.dot)} />
            {row.label}
            <span className="ml-auto font-mono text-white tabular-nums">{row.count}</span>
          </li>
        ))}
      </ul>
      <div className="border-t border-white/[0.07] pt-3">
        <p className="font-title text-[26px] leading-none tracking-[-0.02em]">
          12:48 <span className="text-white/40">→</span> 7:52
        </p>
        <p className="mt-1.5 text-[11px] text-white/45">Every cut can be restored</p>
      </div>
    </div>
  );
}

function Preview() {
  return (
    <div className="relative mx-auto aspect-[9/16] h-[300px] overflow-hidden rounded-[10px] ring-1 ring-white/10 sm:h-[340px] lg:h-[400px]">
      <Speaker look={0} className="absolute inset-0 size-full" />
      <span className="absolute top-2 left-2 rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] text-white/90 backdrop-blur-sm">
        9:16
      </span>
      <span className="absolute inset-x-3 bottom-5 text-center font-title text-[17px] leading-tight font-semibold text-balance text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]">
        the one thing I <span className="text-[#ffe066]">wish</span> I knew
      </span>
    </div>
  );
}

function Transcript(props: { readonly className?: string }) {
  return (
    <div
      className={cn(
        "w-full max-w-[280px] flex-col gap-3 justify-self-start rounded-lg bg-white/[0.04] p-4 text-[12.5px] leading-relaxed ring-1 ring-white/[0.07]",
        props.className,
      )}
    >
      <span className="text-[13px] font-medium">Transcript</span>
      <p className="text-white/80">
        <Cut>So the one thing I—</Cut> <Tag tone="retake">Retake</Tag> So the one thing I wish I
        knew <Cut>um</Cut> when I started
      </p>
      <p className="text-white/80">
        was that <Cut>uh</Cut> nobody watches the first draft. <Tag tone="pause">1.4 s</Tag> You
        just have to ship it.
      </p>
    </div>
  );
}

function Cut(props: { readonly children: string }) {
  return (
    <span className="text-white/30 line-through decoration-[#f0475c]/80 decoration-[1.5px]">
      {props.children}
    </span>
  );
}

function Tag(props: { readonly tone: "retake" | "pause"; readonly children: string }) {
  return (
    <span
      className={cn(
        "rounded px-1 py-px align-[1px] text-[10px] font-medium",
        props.tone === "retake"
          ? "bg-[#f06ad8]/15 text-[#f59be6]"
          : "bg-white/[0.08] text-white/60",
      )}
    >
      {props.children}
    </span>
  );
}

function Controls() {
  return (
    <div className="flex items-center gap-3 px-4 pb-3 md:px-6">
      <span className="hidden flex-1 text-[11px] text-white/45 sm:block">Take 2 of 3</span>
      <div className="flex flex-1 items-center justify-center gap-3 sm:flex-none">
        <span className="grid size-8 place-items-center rounded-full bg-white text-[#0b0b0d]">
          <Play className="size-3.5 translate-x-px fill-current" />
        </span>
        <span className="font-mono text-[12px] text-white/80 tabular-nums">
          0:42.18 <span className="text-white/35">/ 7:52</span>
        </span>
      </div>
      <div className="hidden flex-1 justify-end gap-1 text-white/55 sm:flex">
        <Undo2 className="size-4" />
        <Redo2 className="size-4" />
      </div>
    </div>
  );
}

/** Pieces with a filmstrip and a waveform, and the cut parts folded to red marks. */
function Timeline(props: { readonly tile: string }) {
  const strip = (copy: number) =>
    PIECES.map((piece, index) => (
      <div key={`${copy}-${index}`} className="flex shrink-0 items-stretch">
        <div
          className={cn(
            "relative flex flex-col gap-1.5 rounded-[5px]",
            copy === 0 &&
              index === 1 &&
              "ring-2 ring-white ring-offset-0 before:absolute before:inset-y-0 before:-left-[7px] before:w-[7px] before:rounded-l-[4px] before:bg-white after:absolute after:inset-y-0 after:-right-[7px] after:w-[7px] after:rounded-r-[4px] after:bg-white",
          )}
          style={{ width: piece.width }}
        >
          <svg aria-hidden className="block h-[54px] w-full overflow-hidden rounded-[4px]">
            <rect width="100%" height="100%" fill={`url(#${props.tile})`} />
          </svg>
          <Waveform
            bars={Math.round(piece.width / 4)}
            seed={piece.seed}
            className="h-7 w-full text-[#7dd3c0]/80"
          />
        </div>
        <div className="relative mx-[5px] w-2.5 rounded-[3px] bg-[#f0475c]/85">
          <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded bg-[#f0475c] px-1.5 py-px text-[10px] font-medium whitespace-nowrap">
            {piece.cut}
          </span>
        </div>
      </div>
    ));
  return (
    <div className="relative mt-1 h-[132px] overflow-hidden border-t border-white/[0.06] pt-9 [mask-image:linear-gradient(90deg,transparent,#000_10%,#000_90%,transparent)]">
      <div className="flex w-max motion-safe:animate-[marquee_36s_linear_infinite]">
        <div className="flex pr-0">{strip(0)}</div>
        <div aria-hidden className="flex">
          {strip(1)}
        </div>
      </div>
      <div className="pointer-events-none absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white">
        <span className="absolute top-1.5 left-1/2 size-2.5 -translate-x-1/2 rounded-[3px] bg-white" />
      </div>
    </div>
  );
}

function Toolbar() {
  const tools = [
    { icon: StepBack, label: "−1 frame" },
    { icon: StepForward, label: "+1 frame" },
    { icon: RotateCcw, label: "Restore" },
    { icon: ArrowLeftRight, label: "Move" },
    { icon: Trash2, label: "Delete" },
  ];
  return (
    <div className="flex justify-center gap-1 border-t border-white/[0.06] px-2 py-2.5 sm:gap-4">
      {tools.map((tool) => (
        <span
          key={tool.label}
          className="flex w-16 flex-col items-center gap-1 text-[10px] text-white/55"
        >
          <tool.icon className="size-4 text-white/80" />
          {tool.label}
        </span>
      ))}
    </div>
  );
}
