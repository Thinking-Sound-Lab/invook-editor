// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { sequenceSourceFrame, sourceFrameIndex } from "./sequence.js";

const fps = (numerator: number) => ({ numerator, denominator: 1 });

describe("sequence frames", () => {
  it("lands every frame of a 240-frame 24 fps sequence on the same timeline frame", () => {
    for (let frame = 0; frame < 240; frame += 1) {
      expect(
        sequenceSourceFrame({
          timelineFrame: frame,
          start: 0,
          speed: 1,
          sourceIn: 0,
          projectFps: fps(24),
          assetFps: fps(24),
          frameCount: 240,
          atEnd: "hold",
        }),
      ).toBe(frame);
    }
  });

  it("shows the latest source frame at or before a mismatched project rate", () => {
    expect(
      sequenceSourceFrame({
        timelineFrame: 1,
        start: 0,
        speed: 1,
        sourceIn: 0,
        projectFps: fps(30),
        assetFps: fps(24),
        frameCount: 24,
        atEnd: "none",
      }),
    ).toBe(0);
    expect(
      sequenceSourceFrame({
        timelineFrame: 2,
        start: 0,
        speed: 1,
        sourceIn: 0,
        projectFps: fps(30),
        assetFps: fps(24),
        frameCount: 24,
        atEnd: "none",
      }),
    ).toBe(1);
  });

  it("holds, loops, or drops the picture after the last frame", () => {
    const common = {
      timelineFrame: 5,
      start: 0,
      speed: 1,
      sourceIn: 0,
      projectFps: fps(24),
      assetFps: fps(24),
      frameCount: 4,
    };
    expect(sequenceSourceFrame({ ...common, atEnd: "hold" })).toBe(3);
    expect(sequenceSourceFrame({ ...common, atEnd: "loop" })).toBe(1);
    expect(sequenceSourceFrame({ ...common, atEnd: "none" })).toBeNull();
  });

  it("offsets a video by its source in point", () => {
    expect(
      sourceFrameIndex({
        timelineFrame: 3,
        start: 1,
        speed: 1,
        sourceIn: 10,
        projectFps: fps(24),
        assetFps: fps(24),
      }),
    ).toBe(12);
  });
});
