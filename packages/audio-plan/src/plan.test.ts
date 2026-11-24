// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { RenderGraph } from "@invook/timeline";
import { ffmpegAudioGraph, gainAt, planAudio } from "./plan.js";

const graph = {
  fps: { numerator: 24, denominator: 1 },
  audio: [
    {
      id: "bed",
      trackId: "sound",
      assetId: "tone",
      url: "file://tone.wav",
      start: 12,
      duration: 12,
      sourceIn: 0,
      speed: 1,
      volume: 0.5,
      fadeIn: 6,
      fadeOut: 0,
      muted: false,
    },
    {
      id: "quiet",
      trackId: "sound",
      assetId: "tone",
      url: "file://tone.wav",
      start: 0,
      duration: 12,
      sourceIn: 0,
      speed: 1,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
      muted: true,
    },
  ],
} as Pick<RenderGraph, "fps" | "audio">;

describe("planAudio", () => {
  it("builds a gain envelope and leaves muted clips out of the mix", () => {
    const plan = planAudio(graph);
    expect(plan.sources.map((source) => source.id)).toEqual(["bed"]);
    expect(plan.sampleRate).toBe(48_000);
    const bed = plan.sources[0];
    if (!bed) throw new Error("missing source");
    expect(bed.startSeconds).toBeCloseTo(0.5);
    expect(gainAt(bed.envelope, 0.5)).toBe(0);
    expect(gainAt(bed.envelope, 0.625)).toBeCloseTo(0.25);
    expect(gainAt(bed.envelope, 0.75)).toBeCloseTo(0.5);
    expect(gainAt(bed.envelope, 1)).toBeCloseTo(0.5);
    const filter = ffmpegAudioGraph(plan);
    expect(filter?.filter).toContain("atrim=");
    expect(filter?.filter).toContain("afade=t=in");
    expect(filter?.filter).toContain("volume=0.5");
    expect(filter?.filter).toContain("adelay=");
    expect(filter?.filter).not.toContain("amix=");
  });
});
