// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { useId, type CSSProperties, type ReactNode } from "react";
import { cn } from "@invook/ui/lib/utils";

/** Invook's mark, three level bars with the last one cut in magenta, and the name. */
export function SiteLogo(props: { readonly className?: string }) {
  return (
    <span className={cn("flex items-center gap-2 text-site-strong", props.className)}>
      <SiteMark />
      <span className="font-title text-[21px] leading-none font-medium tracking-[-0.03em]">
        Invook
      </span>
    </span>
  );
}

export function SiteMark(props: { readonly className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-7 shrink-0 place-items-center rounded-[7px] bg-site-inverted text-site-on-inverted",
        props.className,
      )}
    >
      <svg viewBox="0 0 20 20" className="size-5">
        <rect x="3.6" y="7.2" width="2.6" height="5.6" rx="1.3" fill="currentColor" />
        <rect x="8.7" y="3.8" width="2.6" height="12.4" rx="1.3" fill="currentColor" />
        <rect x="13.8" y="6" width="2.6" height="8" rx="1.3" fill="#f06ad8" />
      </svg>
    </span>
  );
}

/** Looks for the illustrated speaker: backdrop, skin, hair and shirt. */
const LOOKS = [
  {
    bg: ["#f8dcef", "#d27fc1"],
    skin: "#eab995",
    shade: "#cf9775",
    hair: "#2a1c19",
    shirt: "#1d1d22",
    collar: "#3a3a42",
    long: true,
  },
  {
    bg: ["#dde6ff", "#7894e0"],
    skin: "#c58c68",
    shade: "#a87150",
    hair: "#141113",
    shirt: "#f3efe7",
    collar: "#d3cdc0",
    long: false,
  },
  {
    bg: ["#f6e7d0", "#cf9d61"],
    skin: "#f1cba9",
    shade: "#d8a784",
    hair: "#7a4a2b",
    shirt: "#2f4a3e",
    collar: "#47695a",
    long: true,
  },
  {
    bg: ["#dbefe2", "#6fa886"],
    skin: "#8c593a",
    shade: "#704425",
    hair: "#0e0b0b",
    shirt: "#ece0cf",
    collar: "#cbb9a1",
    long: false,
  },
  {
    bg: ["#e8e2ff", "#9783e2"],
    skin: "#e3aa84",
    shade: "#c78c67",
    hair: "#c57438",
    shirt: "#25253a",
    collar: "#40405e",
    long: true,
  },
  {
    bg: ["#2b2f3b", "#101219"],
    skin: "#d8a07b",
    shade: "#b9835f",
    hair: "#1a1414",
    shirt: "#4b5cf0",
    collar: "#7180ff",
    long: false,
  },
] as const;

export const SPEAKER_LOOKS = LOOKS.length;

/** The backdrop behind a speaker, as CSS, for cards wider than the speaker. */
export function speakerBackdrop(look: number): CSSProperties {
  const { bg } = LOOKS[look % LOOKS.length]!;
  return {
    backgroundImage: `radial-gradient(60% 50% at 30% 22%, rgb(255 255 255 / 0.45), transparent 70%), linear-gradient(180deg, ${bg[0]}, ${bg[1]})`,
  };
}

/**
 * A person talking to camera, drawn flat on a 90 × 160 (9:16) canvas. Without
 * `backdrop` only the person is drawn, for a card that paints its own backdrop.
 */
export function SpeakerShapes(props: {
  readonly look: number;
  readonly backdrop?: boolean | undefined;
}) {
  const id = useId();
  const look = LOOKS[props.look % LOOKS.length]!;
  const backdrop = props.backdrop ?? true;
  return (
    <>
      {backdrop ? (
        <>
          <defs>
            <linearGradient id={`${id}bg`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={look.bg[0]} />
              <stop offset="1" stopColor={look.bg[1]} />
            </linearGradient>
            <radialGradient id={`${id}glow`} cx="0.3" cy="0.22" r="0.55">
              <stop offset="0" stopColor="#fff" stopOpacity="0.5" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="90" height="160" fill={`url(#${id}bg)`} />
          <rect width="90" height="160" fill={`url(#${id}glow)`} />
          <rect x="60" y="44" width="26" height="2" rx="1" fill="#000" opacity="0.08" />
          <circle cx="70" cy="37" r="5.5" fill="#fff" opacity="0.22" />
        </>
      ) : null}
      {look.long ? (
        <path
          d="M27 84 C25 62 36 57 45 57 C56 57 66 63 64 86 C64 100 66 111 70 121 L20 121 C24 110 27 98 27 84 Z"
          fill={look.hair}
        />
      ) : null}
      <path d="M6 160 C8 131 23 118 45 118 C67 118 82 131 84 160 Z" fill={look.shirt} />
      <path d="M38 97 L52 97 L52 116 C52 122 38 122 38 116 Z" fill={look.shade} />
      <path
        d="M37 118.5 L45 128 L53 118.5"
        fill="none"
        stroke={look.collar}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <ellipse cx="45" cy="81" rx="15.5" ry="18.5" fill={look.skin} />
      <path d="M52 66 C60 72 61 91 51 99 C56 90 57 75 52 66 Z" fill={look.shade} opacity="0.55" />
      <path
        d="M29.5 81 C28 63 37 59.5 45.5 59.5 C55 59.5 62.5 65.5 61 80 C59 72 54 70 47 71 C40 72 34 74.5 31.5 85 Z"
        fill={look.hair}
      />
      <circle cx="53" cy="131" r="1.7" fill="#0d0d0f" />
    </>
  );
}

export function Speaker(props: {
  readonly look: number;
  readonly backdrop?: boolean;
  readonly className?: string;
}) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 90 160"
      preserveAspectRatio="xMidYMid slice"
      className={props.className}
    >
      <SpeakerShapes look={props.look} backdrop={props.backdrop} />
    </svg>
  );
}

/** Bar heights that rise and fall like speech, the same on every render. */
export function speechLevels(count: number, seed: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const phrase = Math.abs(Math.sin(index * 0.21 + seed * 1.7));
    const syllable = Math.abs(Math.sin(index * 1.37 + seed * 3.1));
    const grain = (Math.sin(index * 12.9898 + seed * 78.233) * 43758.5453) % 1;
    return Math.min(1, 0.18 + 0.55 * phrase * syllable + 0.27 * Math.abs(grain));
  });
}

export function Waveform(props: {
  readonly bars: number;
  readonly seed: number;
  readonly className?: string;
}) {
  const levels = speechLevels(props.bars, props.seed);
  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${props.bars * 3} 20`}
      preserveAspectRatio="none"
      className={props.className}
    >
      {levels.map((level, index) => (
        <rect
          key={index}
          x={index * 3}
          y={10 - level * 9.5}
          width="1.8"
          height={level * 19}
          rx="0.9"
          fill="currentColor"
        />
      ))}
    </svg>
  );
}

export type Glow = "violet" | "amber" | "blue" | "rose" | "green" | "night";

/** Every glow, for giving a list of things one each in turn. */
export const GLOW_NAMES: readonly Glow[] = ["violet", "amber", "blue", "rose", "green", "night"];

const GLOWS: Record<Glow, string> = {
  violet:
    "radial-gradient(90% 70% at 95% 0%, rgb(186 120 255 / 0.65), transparent 60%), linear-gradient(128deg, transparent 36%, rgb(255 255 255 / 0.3) 46%, transparent 57%), linear-gradient(160deg, #12082c 0%, #321a78 55%, #a46cf5 100%)",
  amber:
    "radial-gradient(90% 70% at 100% 10%, rgb(255 170 60 / 0.75), transparent 60%), linear-gradient(128deg, transparent 38%, rgb(255 240 200 / 0.4) 48%, transparent 58%), linear-gradient(160deg, #2a0f02 0%, #7a3005 50%, #f29b38 100%)",
  blue: "radial-gradient(90% 70% at 0% 100%, rgb(120 200 255 / 0.7), transparent 60%), linear-gradient(128deg, transparent 40%, rgb(255 255 255 / 0.35) 50%, transparent 60%), linear-gradient(160deg, #06204a 0%, #0b56a8 55%, #6cc0f5 100%)",
  rose: "radial-gradient(90% 70% at 100% 0%, rgb(255 140 190 / 0.7), transparent 60%), linear-gradient(128deg, transparent 38%, rgb(255 255 255 / 0.3) 48%, transparent 58%), linear-gradient(160deg, #2c0716 0%, #8a1d4a 55%, #f08bb4 100%)",
  green:
    "radial-gradient(90% 70% at 0% 100%, rgb(200 240 150 / 0.7), transparent 60%), linear-gradient(128deg, transparent 40%, rgb(255 255 255 / 0.3) 50%, transparent 60%), linear-gradient(160deg, #0b2410 0%, #2e6b1c 55%, #b8e07a 100%)",
  night:
    "radial-gradient(80% 60% at 80% 0%, rgb(240 106 216 / 0.35), transparent 60%), radial-gradient(70% 60% at 0% 100%, rgb(80 120 255 / 0.3), transparent 60%), linear-gradient(160deg, #101014 0%, #17171d 100%)",
};

/** A panel of coloured light, the stage for a piece of product UI. */
export function GlowPanel(props: {
  readonly glow: Glow;
  readonly className?: string;
  readonly children?: ReactNode;
}) {
  return (
    <div
      className={cn("relative isolate overflow-hidden rounded-lg", props.className)}
      style={{ backgroundImage: GLOWS[props.glow] }}
    >
      {props.children}
    </div>
  );
}

/** The dark window that product UI sits in, inside a glow panel. */
export function DarkWindow(props: { readonly className?: string; readonly children: ReactNode }) {
  return (
    <div
      className={cn(
        "rounded-lg bg-[#121214]/95 text-white shadow-[0_24px_60px_-20px_rgb(0_0_0/0.6),0_0_0_1px_rgb(255_255_255/0.08)] backdrop-blur",
        props.className,
      )}
    >
      {props.children}
    </div>
  );
}
