// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  crossfadeGains,
  exportDimensions,
  exportFps,
  joinSides,
  planExport,
  shapeEnds,
  SoundMixer,
  stretchSound,
  textureCoordinate,
} from "./export-plan";

/** How many times a plane crosses zero going up, per second: its pitch, for a pure tone. */
function risingCrossings(plane: Float32Array, sampleRate: number): number {
  let count = 0;
  for (let index = 1; index < plane.length; index += 1) {
    if (plane[index - 1]! < 0 && plane[index]! >= 0) {
      count += 1;
    }
  }
  return count / (plane.length / sampleRate);
}

describe("sound at another speed", () => {
  const rate = 48_000;
  const tone = (seconds: number) => {
    const length = seconds * rate;
    const planar = new Float32Array(length * 2);
    for (let index = 0; index < length; index += 1) {
      const value = 0.5 * Math.sin((2 * Math.PI * 220 * index) / rate);
      planar[index] = value;
      planar[length + index] = value;
    }
    return planar;
  };

  it("keeps the pitch when it plays faster or slower", () => {
    for (const speed of [1.5, 2, 0.75]) {
      const frames = Math.round((2 * rate) / speed);
      const out = stretchSound(tone(2), 2, frames, rate);
      expect(out.length).toBe(frames * 2);
      const left = out.subarray(0, frames);
      // Still 220 Hz, not 220 times the speed.
      expect(Math.abs(risingCrossings(left, rate) - 220)).toBeLessThan(220 * 0.03);
      // And as loud: the grains line up instead of cancelling.
      const middle = left.subarray(Math.round(frames / 4), Math.round((frames * 3) / 4));
      const peak = middle.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
      expect(peak).toBeGreaterThan(0.45);
      expect(peak).toBeLessThan(0.55);
      expect(out.subarray(frames)).toEqual(left);
    }
  });
});

describe("export plan", () => {
  it("caps the short side and keeps the shape", () => {
    expect(exportDimensions(2160, 3840, "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(exportDimensions(3840, 2160, "720p")).toEqual({ width: 1280, height: 720 });
    expect(exportDimensions(2160, 3840, "source")).toEqual({ width: 2160, height: 3840 });
    expect(exportDimensions(640, 360, "1080p")).toEqual({ width: 640, height: 360 });
    expect(exportFps(29.97)).toBe(30);
    expect(exportFps(null)).toBe(30);
  });

  it("puts clips on the frame grid, back to back, and drops ones under a frame", () => {
    expect(
      planExport(
        [
          { sourceId: "s1", in: 1.01, out: 2.49 },
          { sourceId: "s2", in: 0.001, out: 0.01 },
          { sourceId: "s1", in: 3.2, out: 4 },
        ],
        30,
      ),
    ).toEqual([
      { sourceId: "s1", in: 1, out: 2.5, frames: 45, outputStart: 0, speed: 1 },
      { sourceId: "s1", in: 3.2, out: 4, frames: 24, outputStart: 1.5, speed: 1 },
    ]);
  });

  it("plays a clip faster in fewer frames, as the server does", () => {
    expect(
      planExport(
        [
          { sourceId: "s1", in: 0, out: 3, speed: 1.5 },
          { sourceId: "s1", in: 3, out: 4, speed: 0.5 },
        ],
        30,
      ),
    ).toEqual([
      { sourceId: "s1", in: 0, out: 3, frames: 60, outputStart: 0, speed: 1.5 },
      { sourceId: "s1", in: 3, out: 4, frames: 60, outputStart: 2, speed: 0.5 },
    ]);
  });

  it("reads a turned phone frame upright", () => {
    // A portrait video stored sideways needs a quarter turn clockwise: the
    // display's top-left shows the stored frame's bottom-left.
    expect(textureCoordinate(0, 0, 90, false)).toEqual([0, 1]);
    expect(textureCoordinate(1, 0, 90, false)).toEqual([0, 0]);
    expect(textureCoordinate(0, 0, 270, false)).toEqual([1, 0]);
    expect(textureCoordinate(0, 0, 180, false)).toEqual([1, 1]);
    expect(textureCoordinate(0.25, 0.5, 0, false)).toEqual([0.25, 0.5]);
    expect(textureCoordinate(0.25, 0.5, 0, true)).toEqual([0.75, 0.5]);
  });
});

describe("sound over a join", () => {
  it("crossfades at equal power, so a join keeps its loudness", () => {
    for (const position of [0, 0.25, 0.5, 0.9, 1]) {
      const gains = crossfadeGains(position);
      expect(gains.in ** 2 + gains.out ** 2).toBeCloseTo(1, 10);
    }
    expect(crossfadeGains(0)).toEqual({ out: 1, in: 0 });
  });

  it("overlaps each piece's extra sound with the next, keeping both pieces' own sound whole", () => {
    // Two one-channel pieces of 10 samples: the first runs 3 samples past its cut, the second starts 2 before.
    const first = new Float32Array(10 + 3).fill(1);
    const second = new Float32Array(2 + 10).fill(1);
    shapeEnds(first, 1, 0, 3, 0);
    shapeEnds(second, 1, 2, 0, 0);
    // The extra sound fades; the pieces' own sound does not.
    expect([...first.slice(0, 10)]).toEqual(new Array(10).fill(1));
    expect([...second.slice(2)]).toEqual(new Array(10).fill(1));
    const mixer = new SoundMixer(1);
    // The second piece reaches 2 samples back into the first, so those stay pending.
    const a = mixer.add(first, 0, 10, 3, 2);
    const b = mixer.add(second, 2, 10, 0, 0);
    expect(a?.start).toBe(0);
    expect(a?.data.length).toBe(8);
    expect(b?.start).toBe(8);
    expect((a?.data.length ?? 0) + (b?.data.length ?? 0)).toBe(20);
    // Before the cut: the first piece whole, with the second fading in under it.
    expect(b!.data[0]).toBeCloseTo(1 + crossfadeGains(0).in, 6);
    expect(b!.data[1]).toBeCloseTo(1 + crossfadeGains(0.5).in, 6);
    // After it: the second piece whole, with the first fading out over it.
    expect(b!.data[2]).toBeCloseTo(1 + crossfadeGains(0).out, 6);
    expect(b!.data[4]).toBeCloseTo(1 + crossfadeGains(2 / 3).out, 6);
    expect([...b!.data.slice(5)]).toEqual(new Array(7).fill(1));
  });

  it("runs a join over the quiet sound beside each cut, and only that far", () => {
    // 50 levels a second: speech at 60 everywhere but quiet (3) from 2.0 to 2.3 s and 4.96 to 5.0 s.
    const values = new Uint8Array(400).fill(60);
    values.fill(3, 100, 115);
    values.fill(3, 248, 250);
    const levels = { perSecond: 50, values };
    const sides = joinSides(
      [
        { sourceId: "a", in: 0, out: 2 },
        { sourceId: "a", in: 5, out: 6 },
        { sourceId: "b", in: 1, out: 1.05 },
      ],
      (sourceId) => (sourceId === "a" ? levels : null),
    );
    // After 2.0 s the room is quiet for 0.3 s: the join runs the most, 0.1 s.
    expect(sides[0]).toEqual({ before: 0, after: 0.1 });
    // Before 5.0 s only 0.04 s is quiet; after 6.0 s none, so the least, 0.025 s.
    expect(sides[1]!.before).toBeCloseTo(0.04, 6);
    expect(sides[1]!.after).toBe(0.025);
    // No levels for b: the least, and never longer than the piece beside it.
    expect(sides[2]).toEqual({ before: 0.025, after: 0 });
    expect(
      joinSides(
        [
          { sourceId: "a", in: 0, out: 2 },
          { sourceId: "a", in: 5, out: 5.03 },
        ],
        () => levels,
      )[0]!.after,
    ).toBeCloseTo(0.03, 6);
  });
});
