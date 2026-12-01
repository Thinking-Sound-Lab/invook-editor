// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  ArrowDown,
  ArrowRight,
  Check,
  CodeXml,
  Download,
  Film,
  Mic,
  Play,
  Plug,
  ShieldCheck,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { Button } from "@invook/ui/components/button";
import { cn } from "@invook/ui/lib/utils";
import { LogoMark } from "@/components/logo";
import { MarketingActions } from "@/components/marketing-actions";
import { ThemeToggle } from "@/components/theme-toggle";

const repository = "https://github.com/Thinking-Sound-Lab/invook-editor";

/** Things the editor can do today, phrased the way people ask for them. */
const sayings: readonly { say: string; does: string; tone: string }[] = [
  {
    say: "Cut the long pauses",
    does: "Listens for quiet stretches in the sound and takes them out, leaving a breath on each side.",
    tone: "bg-brand-beak",
  },
  {
    say: "Drop the ums and uhs",
    does: "Reads the word timings and removes filler without clipping the words around it.",
    tone: "bg-brand-leaf",
  },
  {
    say: "Keep only the best take",
    does: "Spots lines you said twice, keeps the clean one, and tells you which it kept.",
    tone: "bg-brand-blossom",
  },
  {
    say: "Trim the first five seconds",
    does: "Cuts exactly where you say, in the time you see in the player.",
    tone: "bg-brand-dino-light",
  },
  {
    say: "What's on screen at 0:42?",
    does: "Looks at the frames and tells you what is in the picture before it touches anything.",
    tone: "bg-brand-butter",
  },
  {
    say: "Put the second clip first",
    does: "Arranges several uploads into one video in the order you ask for.",
    tone: "bg-brand-mist",
  },
];

const steps: readonly { title: string; body: string; icon: LucideIcon; tone: string }[] = [
  {
    title: "Connect",
    body: "Add Invook to the AI you already use: Claude, ChatGPT, Cursor or any MCP client.",
    icon: Plug,
    tone: "bg-brand-dino-light",
  },
  {
    title: "Talk",
    body: "Upload a clip and tell your AI what you want, in plain words. Ask again until it feels right.",
    icon: Mic,
    tone: "bg-brand-beak",
  },
  {
    title: "Watch",
    body: "Your AI makes the edit with Invook and replies with a link to watch and download it.",
    icon: Download,
    tone: "bg-brand-leaf",
  },
];

const reasons: readonly { title: string; body: string; icon: LucideIcon }[] = [
  {
    title: "Use the AI you already have",
    body: "Invook brings the editing tools and the rendering. Your Claude or ChatGPT does the talking.",
    icon: Sparkles,
  },
  {
    title: "Every cut is kept",
    body: "Each version lands in your library, so you can always go back.",
    icon: Film,
  },
  {
    title: "Open source, nothing tracked",
    body: "Apache-2.0, no telemetry, and you can run the whole thing yourself.",
    icon: ShieldCheck,
  },
];

export function MarketingPage() {
  return (
    <div className="min-h-svh bg-brand-sky text-brand-ink">
      <SiteHeader />
      <main>
        <Hero />
        <ThingsToSay />
        <HowItWorks />
        <Reasons />
        <FinalCall />
      </main>
      <SiteFooter />
    </div>
  );
}

function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-brand-butter/60 bg-brand-sky/80 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
        <Link href="/" aria-label="Invook home" className="flex items-center gap-2">
          <LogoMark className="bg-brand-dino-deep text-brand-on-primary" />
          <span className="font-display text-xl font-semibold tracking-tight">Invook</span>
        </Link>
        <nav aria-label="Sections" className="hidden items-center gap-6 text-sm md:flex">
          <a className="text-brand-muted hover:text-brand-ink" href="#say">
            What you can say
          </a>
          <a className="text-brand-muted hover:text-brand-ink" href="#how">
            How it works
          </a>
          <a className="text-brand-muted hover:text-brand-ink" href={repository}>
            Source
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle className="hidden text-brand-ink hover:bg-brand-butter/50 sm:inline-flex" />
          <MarketingActions />
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-brand-sky via-brand-sky to-brand-sky-warm">
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-4 pt-12 pb-44 sm:px-6 sm:pt-16 lg:grid-cols-[1.05fr_0.95fr] lg:pb-56">
        <div className="flex flex-col items-start gap-6">
          <span className="inline-flex items-center gap-2 rounded-full border border-brand-butter bg-brand-card/80 px-3 py-1 text-sm font-medium text-brand-muted shadow-sm">
            <span className="grid size-5 place-items-center rounded-full bg-brand-beak text-brand-fern">
              <Mic className="size-3" />
            </span>
            Video editing for Claude, ChatGPT and any AI agent
          </span>
          <h1 className="font-display text-5xl leading-[0.95] font-semibold tracking-tight text-balance sm:text-6xl lg:text-7xl">
            Edit video by just{" "}
            <span className="relative inline-block whitespace-nowrap text-brand-dino-deep">
              talking
              <Squiggle className="absolute -bottom-3 left-0 w-full stroke-brand-beak" />
            </span>
            .
          </h1>
          <p className="max-w-xl text-lg text-pretty text-brand-muted sm:text-xl">
            Connect Invook to your AI and tell it what to cut. It listens to the sound, watches the
            picture, makes the edit with Invook, and hands back the finished video. No timeline to
            learn, no new app.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button
              asChild
              size="lg"
              className="h-12 rounded-full bg-brand-primary px-6 text-base text-brand-on-primary shadow-lg shadow-brand-dino/25 hover:bg-brand-primary/90"
            >
              <Link href="/sign-up?next=%2Fconnect">
                <Plug data-icon="inline-start" />
                Connect your AI
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="ghost"
              className="h-12 rounded-full px-5 text-base text-brand-ink hover:bg-brand-butter/50"
            >
              <a href="#say">
                See what you can say
                <ArrowDown data-icon="inline-end" />
              </a>
            </Button>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-brand-muted">
            {["Free and open source", "Works with Claude and ChatGPT", "Nothing is tracked"].map(
              (item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <Check className="size-4 text-brand-jungle dark:text-brand-leaf" />
                  {item}
                </li>
              ),
            )}
          </ul>
        </div>
        <ConversationScene />
      </div>
      <Hills className="absolute inset-x-0 bottom-0" />
    </section>
  );
}

/** A phone showing an attached clip and a request, the editor at work, and the shorter clip coming back. */
function ConversationScene() {
  return (
    <div aria-hidden className="relative mx-auto w-full max-w-[22rem]">
      <FloatingBubble
        className="-top-6 left-0 bg-brand-blossom text-brand-fern sm:-left-20"
        tilt="-7deg"
        delay="-1s"
      >
        trim the first 5 seconds
      </FloatingBubble>
      <FloatingBubble
        className="top-1/3 -right-24 hidden bg-brand-leaf text-brand-fern sm:block"
        tilt="6deg"
        delay="-3s"
      >
        keep the last take
      </FloatingBubble>
      <FloatingBubble
        className="bottom-16 -left-24 hidden bg-brand-beak text-brand-fern sm:block"
        tilt="-4deg"
        delay="-5s"
      >
        drop the ums
      </FloatingBubble>

      <div className="relative rounded-[2.75rem] border-[10px] border-brand-fern bg-brand-card shadow-2xl shadow-brand-fern/25">
        <div className="absolute top-2 left-1/2 h-5 w-24 -translate-x-1/2 rounded-full bg-brand-fern" />
        <div className="flex flex-col gap-3 px-4 pt-10 pb-5">
          <div className="flex items-center justify-between text-xs text-brand-muted">
            <span className="font-display text-sm font-semibold text-brand-ink">Cut</span>
            <span className="rounded-full bg-brand-butter/60 px-2 py-0.5">GPT · Claude</span>
          </div>

          <div className="ml-auto flex w-[62%] flex-col items-end gap-1.5">
            <DemoClip kind="before" className="w-full" />
            <p className="rounded-2xl rounded-br-md bg-brand-primary px-3 py-2 text-xs text-brand-on-primary">
              Cut the long pauses and the ums.
            </p>
          </div>

          <div className="flex gap-2">
            <LogoMark className="size-6 rounded-md bg-brand-dino-deep text-brand-on-primary" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              {["Listened for pauses", "Read what was said", "Made a rough cut"].map((step) => (
                <span
                  key={step}
                  className="flex items-center gap-1.5 rounded-lg bg-brand-sky-warm/70 px-2 py-1 text-[11px] text-brand-ink"
                >
                  <Check className="size-3 text-brand-jungle dark:text-brand-leaf" />
                  {step}
                </span>
              ))}
              <DemoClip kind="after" className="mt-1 w-full" />
              <p className="text-xs text-brand-ink">
                Done. Took out 18 pauses and 11 filler words.{" "}
                <span className="font-semibold">1:12 → 0:48</span>
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ThingsToSay() {
  return (
    <section id="say" className="relative scroll-mt-16 bg-brand-jungle text-brand-sky">
      <div className="mx-auto max-w-6xl px-4 pt-6 pb-20 sm:px-6 lg:pb-28">
        <p className="font-display text-lg font-medium text-brand-leaf">Things you can say</p>
        <h2 className="mt-2 max-w-2xl font-display text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
          You talk. The editor does the fiddly part.
        </h2>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sayings.map((item) => (
            <li
              key={item.say}
              className="flex flex-col gap-4 rounded-3xl bg-brand-card p-5 text-brand-ink shadow-lg shadow-brand-fern/20"
            >
              <span
                className={cn(
                  "relative self-start rounded-2xl rounded-bl-md px-4 py-2.5 font-display text-lg leading-snug font-semibold text-brand-fern",
                  item.tone,
                )}
              >
                “{item.say}”
              </span>
              <p className="text-sm leading-relaxed text-brand-muted">{item.does}</p>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-sm text-brand-sky/80">
          Speed changes, subtitles and music are on the way. Your AI tells you plainly when
          something isn't possible yet.
        </p>
      </div>
    </section>
  );
}

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-16 bg-brand-sky">
      <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:py-28">
        <h2 className="font-display text-4xl font-semibold tracking-tight sm:text-5xl">
          Connect, talk, watch.
        </h2>
        <ol className="relative mt-12 grid gap-10 md:grid-cols-3 md:gap-6">
          <span
            aria-hidden
            className="absolute top-8 right-[16%] left-[16%] hidden border-t-2 border-dashed border-brand-butter md:block"
          />
          {steps.map((step, index) => (
            <li
              key={step.title}
              className="relative flex flex-col items-start gap-4 md:items-center md:text-center"
            >
              <span
                className={cn(
                  "relative grid size-16 place-items-center rounded-3xl text-brand-fern shadow-md",
                  step.tone,
                  index === 1 && "md:size-20",
                )}
              >
                <step.icon className={cn("size-7", index === 1 && "md:size-8")} />
                <span className="absolute -top-2 -right-2 grid size-6 place-items-center rounded-full bg-brand-ink font-display text-xs font-semibold text-brand-sky">
                  {index + 1}
                </span>
              </span>
              <h3 className="font-display text-2xl font-semibold">{step.title}</h3>
              <p className="max-w-xs text-brand-muted">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Reasons() {
  return (
    <section className="bg-brand-sky-warm">
      <div className="mx-auto grid max-w-6xl gap-4 px-4 py-16 sm:px-6 md:grid-cols-3">
        {reasons.map((reason) => (
          <article
            key={reason.title}
            className="flex gap-4 rounded-3xl border border-brand-butter bg-brand-card p-6"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-dino-light/40 text-brand-dino-deep">
              <reason.icon className="size-5" />
            </span>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-display text-lg font-semibold">{reason.title}</h3>
              <p className="text-sm text-brand-muted">{reason.body}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function FinalCall() {
  return (
    <section className="bg-brand-sky-warm px-4 pb-20 sm:px-6">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] bg-brand-dino-deep px-6 py-16 text-center text-white sm:px-12 dark:bg-brand-jungle">
        <Leaf className="absolute -bottom-6 -left-4 w-32 rotate-12 fill-brand-leaf/80" />
        <Leaf className="absolute -top-8 right-6 w-24 -rotate-[150deg] fill-brand-leaf/60" />
        <span className="absolute top-10 left-[12%] size-3 rounded-full bg-brand-petal" />
        <span className="absolute right-[18%] bottom-12 size-2 rounded-full bg-brand-blossom" />
        <span className="absolute top-1/2 right-[8%] size-2.5 rounded-full bg-brand-beak" />
        <div className="relative flex flex-col items-center gap-6">
          <h2 className="max-w-2xl font-display text-4xl leading-tight font-semibold tracking-tight text-balance sm:text-5xl">
            Your next video is one sentence away.
          </h2>
          <Button
            asChild
            size="lg"
            className="h-12 rounded-full bg-white px-6 text-base text-brand-fern hover:bg-white/90"
          >
            <Link href="/sign-up?next=%2Fconnect">
              Connect your AI
              <ArrowRight data-icon="inline-end" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="bg-brand-fern text-brand-sky dark:text-brand-ink">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-10 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <span className="flex items-center gap-2">
          <LogoMark className="size-7 bg-brand-dino text-white" />
          <span className="font-display text-base font-semibold">Invook</span>
          <span className="opacity-70">© 2026 Invook contributors. Apache-2.0.</span>
        </span>
        <a className="flex items-center gap-2 opacity-80 hover:opacity-100" href={repository}>
          <CodeXml className="size-4" />
          Source on GitHub
        </a>
      </div>
    </footer>
  );
}

function FloatingBubble(props: {
  readonly className: string;
  readonly tilt: string;
  readonly delay: string;
  readonly children: ReactNode;
}) {
  return (
    <span
      style={{ "--tilt": props.tilt, animationDelay: props.delay } as CSSProperties}
      className={cn(
        "absolute z-10 rounded-2xl rounded-bl-md px-3.5 py-2 font-display text-sm font-semibold whitespace-nowrap shadow-lg [transform:rotate(var(--tilt))] motion-safe:animate-float sm:text-base",
        props.className,
      )}
    >
      {props.children}
    </span>
  );
}

/** Speech in the demo clip timelines: the before clip has pauses (null) between them. */
const BEFORE_TRACK: readonly (number | null)[] = [
  16,
  null,
  12,
  null,
  18,
  null,
  10,
  null,
  14,
  null,
  12,
];
const PAUSE_WIDTHS = [7, 5, 9, 4, 6];

/**
 * A demo talking-head clip: a speaker on the jungle scene, a file name, and a
 * timeline. Before, the pauses show in orange; after, the speech runs together
 * in a shorter clip with a playhead moving along it.
 */
function DemoClip(props: { readonly kind: "before" | "after"; readonly className?: string }) {
  const before = props.kind === "before";
  return (
    <div
      className={cn(
        "relative aspect-[4/5] overflow-hidden rounded-xl bg-gradient-to-b from-brand-dino-light via-brand-dino to-brand-jungle shadow-md",
        props.className,
      )}
    >
      <Sun className={cn("absolute top-3 right-3", before ? "size-6" : "size-9")} />
      <Hills className="absolute inset-x-0 bottom-0 opacity-90" compact />
      <Speaker className="absolute bottom-0 left-1/2 h-[64%] -translate-x-1/2" />
      <span className="absolute top-2 left-2 rounded-md bg-black/45 px-1.5 py-0.5 font-mono text-[10px] text-white">
        {before ? "talk.mov" : "cut.mp4"}
      </span>
      <div className="absolute inset-x-2 bottom-2 flex flex-col gap-1">
        <div className="flex items-center gap-1.5">
          {before ? null : (
            <span className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-card/90 text-brand-dino-deep shadow">
              <Play className="size-2.5 translate-x-px fill-current" />
            </span>
          )}
          <ClipTimeline kind={props.kind} />
        </div>
        <div className="flex items-center justify-between font-mono text-[10px] text-white">
          <span>{before ? "18 pauses" : "no pauses"}</span>
          <span className="rounded bg-black/45 px-1">{before ? "1:12" : "0:48"}</span>
        </div>
      </div>
    </div>
  );
}

function ClipTimeline(props: { readonly kind: "before" | "after" }) {
  const before = props.kind === "before";
  const speech = BEFORE_TRACK.filter((width): width is number => width !== null);
  let pause = 0;
  return (
    <span className={cn("relative flex h-1.5 gap-px", before ? "w-full" : "w-2/3")}>
      {before
        ? BEFORE_TRACK.map((width, index) =>
            width === null ? (
              <span
                key={index}
                className="h-full rounded-full bg-brand-beak"
                style={{ flexGrow: PAUSE_WIDTHS[pause++ % PAUSE_WIDTHS.length] }}
              />
            ) : (
              <span
                key={index}
                className="h-full rounded-full bg-white/85"
                style={{ flexGrow: width }}
              />
            ),
          )
        : speech.map((width, index) => (
            <span
              key={index}
              className="h-full bg-white/85 first:rounded-l-full last:rounded-r-full"
              style={{ flexGrow: width }}
            />
          ))}
      {before ? null : (
        <span className="absolute top-1/2 left-0 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-brand-beak ring-2 ring-white motion-safe:animate-playhead" />
      )}
    </span>
  );
}

/** A person talking to camera, with speech arcs that pulse as if they were speaking. */
function Speaker(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={props.className}>
      <path
        d="M14 100 C 18 74, 34 64, 50 64 C 66 64, 82 74, 86 100 Z"
        className="fill-brand-fern"
      />
      <circle cx="50" cy="40" r="17" className="fill-brand-fern" />
      <g
        className="stroke-white motion-safe:animate-pulse"
        fill="none"
        strokeWidth="3"
        strokeLinecap="round"
      >
        <path d="M74 32 C 79 37, 79 45, 74 50" />
        <path d="M82 26 C 90 35, 90 47, 82 56" className="opacity-70" />
      </g>
    </svg>
  );
}

function Squiggle(props: { readonly className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 120 12"
      preserveAspectRatio="none"
      fill="none"
      className={cn("h-3", props.className)}
    >
      <path
        d="M2 7 C 14 1, 24 12, 38 6 S 62 1, 76 7 S 102 12, 118 4"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

function Sun(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 40 40" className={props.className}>
      <circle cx="20" cy="20" r="11" className="fill-brand-beak" />
      <circle cx="20" cy="20" r="17" className="fill-brand-beak/30" />
    </svg>
  );
}

function Leaf(props: { readonly className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 60" className={props.className}>
      <path d="M2 30 C 30 -6, 78 -4, 98 30 C 78 64, 30 66, 2 30 Z" />
      <path d="M8 30 L 92 30" className="stroke-brand-fern/30" strokeWidth="2" fill="none" />
    </svg>
  );
}

/** Misty mountains, a blue ridge and the jungle in front, with a few leaves and flowers. */
function Hills(props: { readonly className?: string; readonly compact?: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 1440 240"
      preserveAspectRatio="none"
      className={cn(props.compact ? "h-16" : "h-36 sm:h-48 lg:h-56", "w-full", props.className)}
    >
      <path
        d="M0 120 C 160 60, 300 70, 430 110 S 700 40, 860 90 S 1140 50, 1260 95 S 1400 80, 1440 70 L1440 240 L0 240 Z"
        className="fill-brand-mist"
      />
      <path
        d="M0 160 C 140 110, 260 120, 400 150 S 640 100, 820 140 S 1100 110, 1250 150 S 1390 140, 1440 130 L1440 240 L0 240 Z"
        className="fill-brand-dino-light"
      />
      <path
        d="M0 200 C 120 170, 230 175, 360 195 S 600 160, 760 190 S 1040 165, 1200 192 S 1380 180, 1440 175 L1440 240 L0 240 Z"
        className="fill-brand-jungle"
      />
      {props.compact ? null : (
        <g>
          <path
            d="M120 200 C 140 160, 180 150, 200 170 C 180 175, 150 185, 120 200 Z"
            className="fill-brand-leaf"
          />
          <path
            d="M1300 196 C 1310 150, 1350 140, 1372 160 C 1350 168, 1325 180, 1300 196 Z"
            className="fill-brand-leaf"
          />
          <circle cx="260" cy="205" r="5" className="fill-brand-blossom" />
          <circle cx="280" cy="212" r="4" className="fill-brand-petal" />
          <circle cx="1180" cy="206" r="5" className="fill-brand-blossom" />
          <circle cx="980" cy="214" r="4" className="fill-white/80" />
        </g>
      )}
    </svg>
  );
}
