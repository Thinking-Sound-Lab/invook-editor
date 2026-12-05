// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Check, Sparkles } from "lucide-react";
import { DarkWindow, GlowPanel, Speaker, Waveform } from "@/components/site/site-art";

/** The sign-in page's picture: a vertical take, the rough cut it got, and a line about it. */
export function AuthArt() {
  return (
    <GlowPanel
      glow="night"
      className="sticky top-3 flex h-[calc(100svh-1.5rem)] flex-col rounded-xl"
    >
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.025)_0_1px,transparent_1px_14px)]"
      />
      <div className="relative flex flex-1 items-center justify-center p-10">
        <div className="relative">
          <div className="aspect-[9/16] h-[min(52svh,440px)] overflow-hidden rounded-xl shadow-[0_40px_80px_-24px_rgb(0_0_0/0.7)] ring-1 ring-white/15">
            <Speaker look={0} className="size-full" />
            <span className="absolute inset-x-4 bottom-6 text-center font-title text-[19px] leading-tight font-semibold text-white [text-shadow:0_1px_8px_rgb(0_0_0/0.45)]">
              the one thing I <span className="text-[#ffe066]">wish</span> I knew
            </span>
          </div>
          <DarkWindow className="absolute top-10 -left-44 w-56 p-3.5">
            <p className="flex items-center justify-between text-[12px] font-medium">
              <span className="flex items-center gap-1.5">
                <Sparkles className="size-3.5 text-[#f06ad8]" /> Rough cut
              </span>
              <span className="rounded bg-emerald-400/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                Done
              </span>
            </p>
            <ul className="mt-3 flex flex-col gap-2 text-[11.5px] text-white/70">
              {[
                ["Pauses", "23"],
                ["Filler words", "14"],
                ["Retakes", "3"],
              ].map(([label, count]) => (
                <li key={label} className="flex items-center gap-2">
                  <Check className="size-3 text-[#7dd3c0]" />
                  {label}
                  <span className="ml-auto font-mono text-white">{count}</span>
                </li>
              ))}
            </ul>
          </DarkWindow>
          <DarkWindow className="absolute top-[46%] -right-40 w-52 p-3.5">
            <p className="text-[11px] text-white/50">Timeline</p>
            <div className="mt-2 flex h-7 items-center gap-1">
              <Waveform bars={18} seed={2} className="h-full flex-[3] text-[#7dd3c0]/90" />
              <span className="h-full w-1.5 rounded-sm bg-[#f0475c]" />
              <Waveform bars={12} seed={5} className="h-full flex-[2] text-[#7dd3c0]/90" />
              <span className="h-full w-1.5 rounded-sm bg-[#f0475c]" />
              <Waveform bars={10} seed={8} className="h-full flex-[2] text-[#7dd3c0]/90" />
            </div>
            <p className="mt-2 font-mono text-[11px] text-white/70">12:48 → 7:52</p>
          </DarkWindow>
        </div>
      </div>
      <div className="relative p-10 pt-0 text-white">
        <p className="max-w-md font-title text-[30px] leading-[1.12] tracking-[-0.025em]">
          Your first rough cut is a minute away.
        </p>
        <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-white/60">
          Upload a take. Invook cuts the silences, filler words and retakes, and you finish it on
          the timeline.
        </p>
      </div>
    </GlowPanel>
  );
}
