// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  ArrowRight,
  Check,
  ChevronRight,
  Cpu,
  FileVideo,
  KeyRound,
  Plus,
  Scale,
  Server,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { PLANS, TRIAL_DAYS } from "@invook/schema/plans";
import { cn } from "@invook/ui/lib/utils";
import { ClaudeMark, CursorMark, OpenAIMark } from "@/components/site/brand-marks";
import {
  DarkWindow,
  GlowPanel,
  Speaker,
  Waveform,
  speakerBackdrop,
} from "@/components/site/site-art";
import { SiteButton } from "@/components/site/site-button";
import { CONNECT_HREF, REPOSITORY, START_HREF } from "@/components/site/site-links";

/**
 * A section's title on the left and its description on the right, the way
 * every section opens. `quiet` greys the part of the title that sets the scene.
 */
export function SectionHeading(props: {
  readonly quiet?: string;
  readonly title: string;
  readonly quietAfter?: string;
  readonly children?: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        "grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-end lg:gap-16",
        props.className,
      )}
    >
      <h2 className="title-md max-w-[24ch] text-site-strong">
        {props.quiet ? <span className="text-site-normal md:block">{props.quiet} </span> : null}
        <span className="md:block">{props.title}</span>
        {props.quietAfter ? (
          <span className="text-site-normal md:block"> {props.quietAfter}</span>
        ) : null}
      </h2>
      {props.children ? (
        <p className="text-lead text-site-normal lg:pb-1.5">{props.children}</p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kinds of video                                                      */
/* ------------------------------------------------------------------ */

type Kind = {
  readonly label: string;
  readonly aspect: number;
  readonly look: number;
  readonly caption: ReactNode;
  readonly style: "bold" | "lower" | "plain";
};

const YOUTUBE: Kind = {
  label: "YouTube explainer",
  aspect: 16 / 9,
  look: 1,
  caption: "here's what nobody tells you",
  style: "plain",
};
const UGC: Kind = {
  label: "UGC ad",
  aspect: 9 / 16,
  look: 2,
  caption: (
    <>
      I tried it for <span className="text-[#ffe066]">30 days</span>
    </>
  ),
  style: "bold",
};
const LESSON: Kind = {
  label: "Course lesson",
  aspect: 4 / 3,
  look: 3,
  caption: "Lesson 3 · Light your face, not the room",
  style: "lower",
};
const FOUNDER: Kind = {
  label: "Founder update",
  aspect: 9 / 16,
  look: 4,
  caption: "we shipped it 🎉",
  style: "bold",
};
const PODCAST: Kind = {
  label: "Podcast clip",
  aspect: 1,
  look: 5,
  caption: "the best advice I ever got",
  style: "bold",
};
const REVIEW: Kind = {
  label: "Product review",
  aspect: 16 / 9,
  look: 0,
  caption: "Honest review, one month in",
  style: "lower",
};
const SALES: Kind = {
  label: "Sales video",
  aspect: 9 / 16,
  look: 3,
  caption: "quick one for you",
  style: "bold",
};
const VLOG: Kind = {
  label: "Vlog",
  aspect: 4 / 5,
  look: 2,
  caption: "day 12 of building in public",
  style: "plain",
};

/** From 768 px: two rows of four, each row as tall as the breakpoint sets. */
const ROWS_WIDE: readonly (readonly Kind[])[] = [
  [YOUTUBE, UGC, LESSON, FOUNDER],
  [PODCAST, REVIEW, SALES, VLOG],
];

/*
 * Under 768 px the rows fill the width with each tile in its own shape, so
 * nothing scrolls sideways and the row is as tall as the shapes make it. The
 * 9:16 videos share a row. Product review, a second 16:9, would need a row of
 * its own, so these widths leave it out.
 */

/** From 640 px to 767 px: two rows. */
const ROWS_MID: readonly (readonly Kind[])[] = [
  [YOUTUBE, PODCAST, VLOG],
  [UGC, FOUNDER, SALES, LESSON],
];

/** On phones: three rows. */
const ROWS_PHONE: readonly (readonly Kind[])[] = [
  [YOUTUBE, PODCAST],
  [UGC, FOUNDER, SALES],
  [LESSON, VLOG],
];

export function VideoKinds() {
  return (
    <section id="product" className="site-section scroll-mt-16 bg-site-canvas">
      <div className="site-container flex flex-col gap-10 lg:gap-12">
        <SectionHeading title="Every kind of talking video," quietAfter="cut the same fast way">
          YouTube explainers, UGC ads, lessons, podcast clips and founder updates. If someone talks
          to camera, Invook tightens it.
        </SectionHeading>
        <div className="flex flex-col gap-3 md:gap-4">
          {ROWS_PHONE.map((kinds, index) => (
            <KindRow key={`phone-${index}`} kinds={kinds} className="sm:hidden" />
          ))}
          {ROWS_MID.map((kinds, index) => (
            <KindRow key={`mid-${index}`} kinds={kinds} className="max-sm:hidden md:hidden" />
          ))}
          {ROWS_WIDE.map((kinds, index) => (
            <KindRow
              key={`wide-${index}`}
              kinds={kinds}
              className="max-md:hidden md:h-[220px] lg:h-[260px]"
            />
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * Tiles share the row's width in proportion to their aspect. With no height
 * set, each keeps its shape and the row is as tall as that makes it.
 */
function KindRow(props: { readonly kinds: readonly Kind[]; readonly className: string }) {
  return (
    <ul className={cn("flex gap-3 md:gap-4", props.className)}>
      {props.kinds.map((kind) => (
        <li
          key={kind.label}
          className="relative min-w-0 basis-0 overflow-hidden rounded-lg"
          style={
            {
              ...speakerBackdrop(kind.look),
              flexGrow: kind.aspect,
              aspectRatio: String(kind.aspect),
            } as CSSProperties
          }
        >
          <Speaker
            look={kind.look}
            backdrop={false}
            className={cn(
              "absolute bottom-0 h-[92%]",
              kind.aspect > 1.2 ? "left-[12%] w-auto" : "left-1/2 w-auto -translate-x-1/2",
            )}
          />
          <span className="absolute top-2.5 left-2.5 rounded-[4px] bg-white px-1.5 py-0.5 text-[11px] font-medium text-[#171717] shadow-sm md:text-[12px]">
            {kind.label}
          </span>
          <KindCaption kind={kind} />
        </li>
      ))}
    </ul>
  );
}

function KindCaption(props: { readonly kind: Kind }) {
  if (props.kind.style === "lower") {
    return (
      <span className="absolute bottom-4 left-4 max-w-[70%] rounded-[4px] bg-black/55 px-2.5 py-1.5 text-[12px] leading-snug font-medium text-white backdrop-blur-sm lg:text-[13px]">
        {props.kind.caption}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "absolute inset-x-3 bottom-4 text-center leading-tight text-balance text-white [text-shadow:0_1px_10px_rgb(0_0_0/0.45)]",
        props.kind.style === "bold"
          ? "font-title text-[15px] font-semibold max-[360px]:text-[13px] md:text-[17px] lg:text-[19px]"
          : "text-[12px] font-medium md:text-[13px]",
        props.kind.aspect > 1.2 && "right-6 left-auto max-w-[46%] text-right",
      )}
    >
      {props.kind.caption}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* How it works                                                        */
/* ------------------------------------------------------------------ */

export function HowItWorks() {
  return (
    <section id="how" className="site-section scroll-mt-16 bg-site-surface">
      <div className="site-container flex flex-col gap-10 lg:gap-14">
        <SectionHeading quiet="Start with raw takes," title="finish with a clean cut">
          Bring the takes straight off your phone. Invook does the slow first pass, and you make the
          calls that need taste.
        </SectionHeading>
        <div className="grid border-y border-site-line md:grid-cols-3">
          <Step
            number="1"
            title="Drop in every take"
            body="Upload one video or several from a phone or camera. They line up in name order, ready to cut into one."
            glow="violet"
            className="md:border-r md:border-site-line md:pr-8"
          >
            <UploadWindow />
          </Step>
          <Step
            number="2"
            title="Get the rough cut in one pass"
            body="Each take is transcribed, then silences, filler words and repeated lines come out. Nothing is thrown away."
            glow="amber"
            className="border-t border-site-line md:border-t-0 md:border-r md:px-8"
          >
            <RoughCutWindow />
          </Step>
          <Step
            number="3"
            title="Fix it by eye, then export"
            body="Drag an edge, nudge a frame, restore a cut. Export at 720p, 1080p or full size, in the shape you shot."
            glow="blue"
            className="border-t border-site-line md:border-t-0 md:pl-8"
          >
            <ExportWindow />
          </Step>
        </div>
        <AgentStrip />
      </div>
    </section>
  );
}

function Step(props: {
  readonly number: string;
  readonly title: string;
  readonly body: string;
  readonly glow: "violet" | "amber" | "blue";
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <article className={cn("flex flex-col gap-6 py-8 md:py-10", props.className)}>
      <div className="flex flex-col gap-2">
        <span className="font-mono text-[12px] text-site-weak">0{props.number}</span>
        <h3 className="text-[17px] font-medium tracking-[-0.01em] text-site-strong">
          {props.title}
        </h3>
        <p className="text-[15px] leading-relaxed text-site-normal">{props.body}</p>
      </div>
      <GlowPanel glow={props.glow} className="grid aspect-[4/3] place-items-center p-5">
        {props.children}
      </GlowPanel>
    </article>
  );
}

function UploadWindow() {
  const files = [
    { name: "take-1.mov", size: "4:12", done: 1 },
    { name: "take-2.mov", size: "3:58", done: 1 },
    { name: "take-3.mov", size: "2:31", done: 0.64 },
  ];
  return (
    <DarkWindow className="w-full p-4">
      <p className="text-[12px] font-medium">Uploading 3 takes</p>
      <ul className="mt-3 flex flex-col gap-3">
        {files.map((file) => (
          <li key={file.name} className="flex flex-col gap-1.5">
            <span className="flex items-center gap-2 text-[11.5px] text-white/75">
              <FileVideo className="size-3.5 text-white/50" />
              {file.name}
              <span className="ml-auto font-mono text-white/45">{file.size}</span>
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-white/10">
              <span
                className={cn(
                  "block h-full rounded-full",
                  file.done === 1 ? "bg-[#7dd3c0]" : "bg-[#f06ad8]",
                )}
                style={{ width: `${file.done * 100}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </DarkWindow>
  );
}

function RoughCutWindow() {
  return (
    <DarkWindow className="w-full p-4 text-[12.5px] leading-relaxed">
      <p className="flex items-center gap-1.5 text-[12px] font-medium">
        <Sparkles className="size-3.5 text-[#f06ad8]" /> Rough cut
      </p>
      <p className="mt-2 text-white/80">
        <span className="text-white/30 line-through decoration-[#f0475c]">um</span> Today I want to{" "}
        <span className="text-white/30 line-through decoration-[#f0475c]">uh</span> show you how I
        film <span className="rounded bg-white/10 px-1 text-[10px] text-white/55">1.8 s</span> in
        one take.
      </p>
      <div className="mt-3 flex gap-1.5">
        {["23 pauses", "14 fillers", "3 retakes"].map((chip) => (
          <span
            key={chip}
            className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-white/65"
          >
            {chip}
          </span>
        ))}
      </div>
    </DarkWindow>
  );
}

function ExportWindow() {
  return (
    <DarkWindow className="w-full p-4">
      <div className="flex items-center justify-between text-[12px]">
        <span className="font-medium">Export</span>
        <span className="rounded bg-white/[0.08] px-1.5 py-0.5 text-[10px] text-white/70">
          1080 × 1920
        </span>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="aspect-[9/16] h-16 overflow-hidden rounded-[4px] ring-1 ring-white/10">
          <Speaker look={0} className="size-full" />
        </div>
        <div className="flex flex-1 flex-col gap-1.5">
          <span className="text-[11.5px] text-white/75">launch-video.mp4</span>
          <span className="h-1 overflow-hidden rounded-full bg-white/10">
            <span className="block h-full w-[72%] rounded-full bg-[linear-gradient(90deg,#dd41c6,#f770e3)]" />
          </span>
          <span className="text-[10.5px] text-white/45">On this device · 72%</span>
        </div>
      </div>
    </DarkWindow>
  );
}

function AgentStrip() {
  return (
    <div className="flex flex-col gap-5 rounded-lg bg-[#171717] p-5 text-white ring-1 ring-white/10 sm:flex-row sm:items-center sm:gap-6 sm:p-4 sm:pl-5">
      <span aria-hidden className="flex shrink-0 -space-x-1.5">
        {[
          { icon: ClaudeMark, tone: "bg-[#d97757] text-white" },
          { icon: OpenAIMark, tone: "bg-white text-black" },
          { icon: CursorMark, tone: "bg-black text-white ring-1 ring-white/15" },
        ].map((item, index) => (
          <span
            key={index}
            className={cn(
              "grid size-10 place-items-center rounded-[10px] shadow-[0_4px_12px_rgb(0_0_0/0.35)]",
              item.tone,
              index === 0 && "-rotate-6",
              // The rotated tiles would paint over the middle one; keep it on top of the fan.
              index === 1 && "relative z-10",
              index === 2 && "rotate-6",
            )}
          >
            <item.icon className="size-5" />
          </span>
        ))}
      </span>
      <div className="flex-1">
        <p className="text-[16px] font-medium">Run Invook from the AI tools you already use</p>
        <p className="mt-0.5 text-[14px] text-white/60">
          Connect Claude, ChatGPT, Cursor or any MCP client, and ask for the cut in plain words.
        </p>
      </div>
      <SiteButton href={CONNECT_HREF} variant="light" icon={<ChevronRight />}>
        Connect your AI
      </SiteButton>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Export on the device                                                */
/* ------------------------------------------------------------------ */

export function ExportCallout() {
  return (
    <section className="site-section bg-[linear-gradient(180deg,var(--site-surface)_0%,var(--site-surface)_50%,var(--site-canvas)_50%)] pt-0!">
      <div className="site-container">
        <div className="grid overflow-hidden rounded-xl bg-site-raised shadow-[0_1px_2px_rgb(0_0_0/0.04),0_0_0_1px_var(--site-line)] lg:grid-cols-2">
          <div className="flex flex-col justify-center gap-5 p-7 md:p-12">
            <h2 className="title-md text-site-strong">
              <span className="text-site-normal">Your cut is ready,</span> and so is the 9:16 file
            </h2>
            <p className="text-lead text-site-normal">
              Exports render in your browser, on your computer's own graphics chip, in the shape you
              shot. If a browser can't, Invook's server renders it instead.
            </p>
            <ul className="flex flex-col gap-2.5 text-[15px] text-site-normal">
              {[
                "Vertical stays vertical, landscape stays landscape",
                "720p, 1080p or the full source size",
                "No upload queue for the final file",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2.5">
                  <Check className="size-4 text-site-brand" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <GlowPanel
            glow="green"
            className="grid min-h-[340px] place-items-center rounded-none p-6 md:p-10"
          >
            <div className="flex items-end gap-4">
              <div className="aspect-[9/16] h-56 overflow-hidden rounded-lg shadow-[0_24px_50px_-16px_rgb(0_0_0/0.55)] ring-1 ring-white/20 md:h-72">
                <Speaker look={3} className="size-full" />
              </div>
              <DarkWindow className="mb-6 w-52 p-3.5 md:w-60">
                <p className="text-[12px] font-medium">Exporting on this device</p>
                <span className="mt-2.5 block h-1 overflow-hidden rounded-full bg-white/10">
                  <span className="block h-full w-[64%] rounded-full bg-[linear-gradient(90deg,#dd41c6,#f770e3)]" />
                </span>
                <dl className="mt-3 grid grid-cols-2 gap-y-1.5 text-[11px]">
                  <dt className="text-white/45">Size</dt>
                  <dd className="text-right text-white/80">1080 × 1920</dd>
                  <dt className="text-white/45">Uses</dt>
                  <dd className="text-right text-white/80">GPU</dd>
                  <dt className="text-white/45">Done</dt>
                  <dd className="text-right text-white/80">64%</dd>
                </dl>
              </DarkWindow>
            </div>
          </GlowPanel>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* It reads the take                                                   */
/* ------------------------------------------------------------------ */

export function ReadsTheTake() {
  const found = [
    { what: "Silences", count: "23", how: "From the sound level", tone: "bg-white" },
    { what: "Filler words", count: "14", how: "um, uh, er", tone: "bg-[#f7b14b]" },
    { what: "Retakes", count: "3", how: "Lines said again", tone: "bg-[#f06ad8]" },
    { what: "Kept", count: "7:52", how: "Out of 12:48", tone: "bg-[#7dd3c0]" },
  ];
  return (
    <section id="reads" className="site-section scroll-mt-16 bg-site-canvas">
      <div className="site-container flex flex-col gap-10 lg:gap-14">
        <SectionHeading quiet="It reads the take," title="not just the waveform">
          A speech model writes down every word with its timing. A language model reads it like an
          editor would, and spots the line you started over.
        </SectionHeading>
        <div className="grid border border-site-line lg:grid-cols-[1.1fr_auto_1fr]">
          <div className="flex flex-col gap-4 bg-site-surface p-6 md:p-10">
            <span className="self-start rounded-[4px] bg-site-raised px-1.5 py-0.5 text-[12px] font-medium text-site-strong shadow-[0_0_0_1px_var(--site-line)]">
              Your take
            </span>
            <div className="flex flex-col gap-3 text-[16px] leading-relaxed text-site-strong md:text-[17px]">
              <p>
                <Mark kind="filler">Um,</Mark> okay.{" "}
                <Mark kind="retake">So if you only remember one</Mark>{" "}
                <Mark kind="pause">1.6 s</Mark> So if you only remember one thing from this video,
              </p>
              <p>
                it's that <Mark kind="filler">uh</Mark> the first cut should be fast and ugly.
              </p>
              <p>
                <Mark kind="pause">2.1 s</Mark> Fix it after. <Mark kind="filler">Like,</Mark>{" "}
                always after.
              </p>
            </div>
            <Waveform bars={120} seed={7} className="mt-2 h-10 w-full text-site-faint" />
          </div>
          <div className="flex items-center justify-center border-y border-site-line px-6 py-4 lg:border-x lg:border-y-0 lg:py-0">
            <span className="flex items-center gap-1.5 rounded-[4px] bg-[linear-gradient(225deg,#f770e3_0%,#dd41c6_100%)] px-2 py-1 text-[12px] font-semibold text-white lg:flex-col lg:px-1.5 lg:py-2">
              Cut
              <ArrowRight className="size-3.5 rotate-90 lg:rotate-0" />
            </span>
          </div>
          <div className="flex flex-col p-6 md:p-10">
            <h3 className="title-xs text-site-strong">What the rough cut found</h3>
            <dl className="mt-6 flex flex-col">
              {found.map((row) => (
                <div
                  key={row.what}
                  className="grid grid-cols-[1fr_auto] items-baseline gap-x-6 gap-y-0.5 border-t border-site-line py-3.5 sm:grid-cols-[9rem_1fr_auto]"
                >
                  <dt className="flex items-center gap-2 text-[15px] font-medium text-site-strong">
                    <span className={cn("size-2 rounded-full ring-1 ring-black/10", row.tone)} />
                    {row.what}
                  </dt>
                  <dd className="order-3 col-span-2 text-[14px] text-site-weak sm:order-none sm:col-span-1">
                    {row.how}
                  </dd>
                  <dd className="font-mono text-[15px] text-site-strong tabular-nums">
                    {row.count}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}

function Mark(props: { readonly kind: "filler" | "retake" | "pause"; readonly children: string }) {
  if (props.kind === "pause") {
    return (
      <span className="rounded-[4px] bg-site-line px-1.5 py-0.5 align-[2px] font-mono text-[11px] text-site-weak">
        {props.children}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "rounded-[3px] px-0.5 text-site-weak line-through decoration-[1.5px]",
        props.kind === "filler"
          ? "bg-[#f7b14b]/15 decoration-[#e08a10]"
          : "bg-site-brand-weak decoration-site-brand",
      )}
    >
      {props.children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Creators and agents                                                 */
/* ------------------------------------------------------------------ */

export function CreatorsAndAgents() {
  return (
    <section id="agents" className="site-section scroll-mt-24 bg-site-canvas pt-0!">
      <div className="site-container">
        <div className="relative isolate overflow-hidden rounded-xl bg-[#3b82f6] text-white">
          <Steps className="absolute -bottom-px -left-px" />
          <Steps className="absolute -top-px -right-px rotate-180" />
          <div className="relative grid items-end gap-8 p-7 md:p-12 lg:grid-cols-[1fr_1fr] lg:p-14">
            <div className="flex flex-col items-start gap-6 lg:pb-6">
              <h2 className="title-lg max-w-[16ch]">Built for creators and their agents</h2>
              <p className="max-w-md text-[17px] leading-relaxed text-white/85">
                The same editing tools run in the editor, in an MCP server and in the{" "}
                <code className="rounded bg-white/15 px-1 py-0.5 font-mono text-[14px]">
                  invook
                </code>{" "}
                command line. Let your agent make the cut, then finish it by eye.
              </p>
              <SiteButton href={START_HREF} size="lg" icon={<ChevronRight />}>
                Make your first cut
              </SiteButton>
            </div>
            <CreatorAndAgentArt className="mx-auto w-full max-w-[460px] lg:-mb-14" />
          </div>
        </div>
      </div>
    </section>
  );
}

function Steps(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 160 160" className={cn("size-32 md:size-44", props.className)}>
      <path d="M0 160 V64 H96 V160 Z" fill="#fff" opacity="0.08" />
      <path d="M0 160 V100 H60 V160 Z" fill="#fff" opacity="0.1" />
      <path d="M0 160 V128 H32 V160 Z" fill="#fff" opacity="0.12" />
    </svg>
  );
}

/** A person at a camera and an agent's terminal, drawn in white line. */
function CreatorAndAgentArt(props: { readonly className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 460 260"
      fill="none"
      stroke="#fff"
      strokeWidth="5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
    >
      <circle cx="120" cy="92" r="40" />
      <path d="M104 84 v8 M136 84 v8" />
      <path d="M110 108 q10 8 20 0" />
      <path d="M40 260 v-30 c0 -42 36 -70 80 -70 s80 28 80 70 v30" />
      <path d="M196 150 l26 -14 v40 l-26 -14" opacity="0.7" />
      <rect x="270" y="90" width="150" height="110" rx="14" />
      <path d="M270 118 h150" />
      <circle cx="288" cy="104" r="2.5" fill="#fff" />
      <circle cx="300" cy="104" r="2.5" fill="#fff" />
      <path d="M292 146 l14 12 l-14 12" />
      <path d="M318 170 h30" />
      <path d="M300 260 v-28 c0 -12 10 -22 22 -22 h46 c12 0 22 10 22 22 v28" />
      <path d="M345 90 v-22" />
      <circle cx="345" cy="62" r="6" fill="#fff" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Open source                                                         */
/* ------------------------------------------------------------------ */

export function OpenSource() {
  const promises = [
    {
      icon: Scale,
      title: "Apache-2.0, all of it",
      body: "Read every line, from the cut planner to the renderer. Fork it, change it, ship it.",
    },
    {
      icon: Server,
      title: "Run it on your own machine",
      body: "One Docker command brings up the editor and the API, with ffmpeg inside. Nothing else to install.",
    },
    {
      icon: KeyRound,
      title: "Your keys, your videos",
      body: "Bring your own Deepgram, OpenAI or Anthropic key. No analytics and no tracking in the app.",
    },
  ];
  const facts = [
    { value: "100%", title: "Open source", body: "Editor, API, renderer, CLI and MCP server." },
    { value: "0", title: "Trackers", body: "No telemetry in the app or the site." },
    {
      value: "3",
      title: "Ways to edit",
      body: "The web editor, MCP clients and the command line.",
    },
    { value: "9:16", title: "Stays 9:16", body: "Exports keep the shape your phone recorded." },
  ];
  return (
    <section id="open-source" className="site-section scroll-mt-16 bg-site-surface">
      <div className="site-container flex flex-col gap-10 lg:gap-14">
        <SectionHeading title="Open source," quietAfter="from the editor to the renderer">
          Invook is built in the open. Run the hosted app, or the whole stack yourself.
        </SectionHeading>
        <div className="border border-site-line bg-site-raised">
          <div className="grid md:grid-cols-3">
            {promises.map((item, index) => (
              <article
                key={item.title}
                className={cn(
                  "flex flex-col gap-3 p-6 md:p-8",
                  index > 0 && "border-t border-site-line md:border-t-0 md:border-l",
                )}
              >
                <item.icon className="size-5 text-site-brand" />
                <h3 className="text-[17px] font-medium tracking-[-0.01em] text-site-strong">
                  {item.title}
                </h3>
                <p className="text-[15px] leading-relaxed text-site-normal">{item.body}</p>
              </article>
            ))}
          </div>
          <div className="grid grid-cols-2 border-t border-site-line lg:grid-cols-4">
            {facts.map((fact, index) => (
              <div
                key={fact.title}
                className={cn(
                  "flex flex-col gap-1.5 p-6 md:p-8",
                  index % 2 === 1 && "border-l border-site-line",
                  index >= 2 && "border-t border-site-line lg:border-t-0",
                  index === 2 && "lg:border-l",
                )}
              >
                <span className="font-title text-[34px] leading-none tracking-[-0.03em] text-site-brand md:text-[40px]">
                  {fact.value}
                </span>
                <span className="mt-2 text-[15px] font-medium text-site-strong">{fact.title}</span>
                <span className="text-[13.5px] leading-snug text-site-weak">{fact.body}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-[14px] text-site-normal">
          <span className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-site-brand" /> Sign-in for MCP clients uses Invook's
            own OAuth server
          </span>
          <span className="flex items-center gap-2">
            <Cpu className="size-4 text-site-brand" /> Exports on your device's GPU
          </span>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Pricing                                                             */
/* ------------------------------------------------------------------ */

/** The hosted plans (ADR 0050). The same data the plans page and the server use. */
export function Pricing() {
  return (
    <section id="pricing" className="site-section scroll-mt-16 bg-site-canvas">
      <div className="site-container flex flex-col gap-10 lg:gap-14">
        <SectionHeading quiet="Pricing," title="by the hours you film">
          Every plan starts with a {TRIAL_DAYS}-day free trial. Hours are the length of the takes
          you upload. Edits and exports never count.
        </SectionHeading>
        <div className="grid border border-site-line bg-site-raised md:grid-cols-3">
          {PLANS.map((plan, index) => {
            const popular = plan.id === "pro";
            return (
              <article
                key={plan.id}
                className={cn(
                  "relative flex flex-col gap-6 p-6 md:p-8",
                  index > 0 && "border-t border-site-line md:border-t-0 md:border-l",
                  popular && "bg-site-surface",
                )}
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[19px] font-medium tracking-[-0.01em] text-site-strong">
                      {plan.name}
                    </h3>
                    {popular ? (
                      <span className="flex items-center gap-1 rounded-full bg-site-brand/10 px-2 py-0.5 text-[12px] font-medium text-site-brand-strong">
                        <Sparkles className="size-3" />
                        Most popular
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[15px] text-site-normal">{plan.summary}</p>
                </div>
                <p className="flex items-baseline gap-1.5">
                  <span className="font-title text-[44px] leading-none tracking-[-0.03em] text-site-strong">
                    ${plan.priceUsd.month}
                  </span>
                  <span className="text-[15px] text-site-weak">/month</span>
                </p>
                <ul className="flex flex-1 flex-col gap-3">
                  {plan.features.map((feature) => (
                    <li
                      key={feature}
                      className="flex items-start gap-2.5 text-[15px] leading-snug text-site-normal"
                    >
                      <Check className="mt-0.5 size-4 shrink-0 text-site-brand" />
                      {feature}
                    </li>
                  ))}
                </ul>
                <SiteButton
                  href={START_HREF}
                  variant={popular ? "brand" : "primary"}
                  size="lg"
                  icon={<ArrowRight />}
                  className="w-full"
                >
                  Start free trial
                </SiteButton>
              </article>
            );
          })}
        </div>
        <p className="text-[14px] text-site-weak">
          Prices in US dollars. Pay yearly and save a third. Running Invook on your own server is
          free.
        </p>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Final call                                                          */
/* ------------------------------------------------------------------ */

export function FinalCall() {
  return (
    <section className="site-section bg-site-canvas">
      <div className="site-container">
        <div className="relative isolate overflow-hidden rounded-xl bg-[#111112] px-6 py-16 text-center text-white ring-1 ring-white/10 md:py-24">
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.035)_0_1px,transparent_1px_14px)]"
          />
          <div
            aria-hidden
            className="absolute inset-x-0 -top-24 -z-10 mx-auto h-64 max-w-2xl rounded-full bg-[#dd41c6]/25 blur-3xl"
          />
          <h2 className="title-lg mx-auto max-w-[19ch]">
            Your next video, cut before your coffee cools
          </h2>
          <p className="mx-auto mt-5 max-w-md text-[17px] leading-relaxed text-white/65">
            Upload a take and watch the rough cut appear. Try it free for 3 days.
          </p>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <SiteButton href={START_HREF} variant="brand" size="lg" icon={<ArrowRight />}>
              Start free trial
            </SiteButton>
            <SiteButton
              href={REPOSITORY}
              size="lg"
              className="bg-white/[0.06] text-white shadow-[inset_0_0_0_1px_rgb(255_255_255/0.14)] hover:bg-white/[0.1]"
              variant="ghost"
            >
              Read the source
            </SiteButton>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Questions                                                           */
/* ------------------------------------------------------------------ */

const QUESTIONS: readonly { q: string; a: ReactNode }[] = [
  {
    q: "What is Invook, and who is it for?",
    a: "Invook is a video editor for people who talk to camera: YouTubers, UGC creators, teachers, founders. Upload one take or several and it makes the rough cut. You fix the rest on a timeline and export.",
  },
  {
    q: "What does the rough cut take out?",
    a: "Pauses longer than about four tenths of a second, filler words such as um and uh, and retakes, where you started a line again. A little air is kept around each word so nothing sounds clipped.",
  },
  {
    q: "How does it find filler words and retakes?",
    a: "A speech service, Deepgram or OpenAI's Whisper, writes down every word with its timing. A language model then reads the transcript and marks lines you repeated, keeping the take you finished. Without a speech key, Invook still cuts pauses from the sound level.",
  },
  {
    q: "Can I undo what the AI cut?",
    a: "Yes. Cut parts stay on the timeline as red marks that show what they held. Tap one to restore it, drag any edge, or step it a frame at a time. Undo and redo cover every change, and edits save as you go.",
  },
  {
    q: "Will my vertical video stay vertical?",
    a: "Yes. The export keeps the shape you recorded, so 9:16 stays 9:16, at 720p, 1080p or the full source size.",
  },
  {
    q: "Where does the export happen?",
    a: "In your browser, on your computer's graphics chip, using WebCodecs and WebGL. When a browser can't do that, Invook's server renders the file instead.",
  },
  {
    q: "Does it work with Claude or ChatGPT?",
    a: "Yes. The editing tools are also an MCP server and a command line, so Claude, ChatGPT, Cursor or another agent can make the cut, and you can open the result in the editor.",
  },
  {
    q: "How much does it cost? Can I host it myself?",
    a: (
      <>
        The hosted app has three plans, from $29 a month, and each starts with a 3-day free trial. A
        plan is measured in hours of footage you upload; edits and exports never count. Invook is
        also open source under Apache-2.0, so you can run the editor and the API yourself with
        Docker and your own keys, free. The code is on{" "}
        <a
          href={REPOSITORY}
          className="text-site-strong underline underline-offset-4 hover:text-site-brand-strong"
        >
          GitHub
        </a>
        .
      </>
    ),
  },
];

export function Questions() {
  return (
    <section id="faq" className="site-section scroll-mt-16 bg-site-canvas">
      <div className="site-container grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] lg:gap-16">
        <div className="flex flex-col gap-4">
          <h2 className="title-lg max-w-[10ch] text-site-strong">Frequently asked questions</h2>
          <p className="text-[15px] text-site-normal">
            Something else?{" "}
            <a
              href={`${REPOSITORY}/issues`}
              className="text-site-strong underline underline-offset-4 hover:text-site-brand-strong"
            >
              Ask on GitHub
            </a>
            .
          </p>
        </div>
        <div className="flex flex-col">
          {QUESTIONS.map((item) => (
            <details
              key={item.q}
              name="faq"
              className="group border-b border-site-line [&_summary::-webkit-details-marker]:hidden"
            >
              <summary className="flex cursor-pointer items-start gap-4 py-5 text-[17px] leading-snug font-medium text-site-strong outline-none focus-visible:text-site-brand-strong md:text-[18px]">
                <Plus className="mt-0.5 size-5 shrink-0 text-site-brand transition-transform duration-300 group-open:rotate-45 motion-reduce:transition-none" />
                {item.q}
              </summary>
              <p className="pr-4 pb-6 pl-9 text-[15.5px] leading-relaxed text-site-normal">
                {item.a}
              </p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
