// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  FOLDED_GAP_PX,
  clipsFromCut,
  cutDuration,
  cutFromClips,
  gapLabel,
  gapsOf,
  isUncut,
  layoutCut,
  moveEdge,
  moveSource,
  outputToSource,
  outputToX,
  placeCut,
  removeSpan,
  restoreGap,
  segmentAt,
  sourceToOutput,
  stepFrames,
  type CutSource,
} from "./cut-model";

const talk: CutSource = { id: "s1", durationSeconds: 10, fps: 25 };
const broll: CutSource = { id: "s2", durationSeconds: 4, fps: null };
const sources = [talk, broll];

const roughCut = cutFromClips(sources, [
  { sourceId: "s1", in: 1, out: 3 },
  { sourceId: "s1", in: 4, out: 9 },
  { sourceId: "s2", in: 0, out: 4 },
]);

describe("cut model", () => {
  it("round-trips the timeline's clips and keeps every video in the order", () => {
    expect(roughCut.order).toEqual(["s1", "s2"]);
    expect(clipsFromCut(roughCut)).toEqual([
      { sourceId: "s1", in: 1, out: 3 },
      { sourceId: "s1", in: 4, out: 9 },
      { sourceId: "s2", in: 0, out: 4 },
    ]);
    const left = cutFromClips(sources, [{ sourceId: "s2", in: 0, out: 4 }]);
    expect(left.order).toEqual(["s2", "s1"]);
    expect(left.kept["s1"]).toEqual([]);
  });

  it("knows a video the rough cut has not touched", () => {
    expect(isUncut(roughCut, broll)).toBe(true);
    expect(isUncut(roughCut, talk)).toBe(false);
  });

  it("maps finished-video time to source time and back", () => {
    const placed = placeCut(roughCut);
    expect(cutDuration(roughCut)).toBe(11);
    expect(outputToSource(placed, 2.5)).toMatchObject({ time: 4.5, span: { sourceId: "s1" } });
    expect(outputToSource(placed, 8)).toMatchObject({ time: 1, span: { sourceId: "s2" } });
    expect(outputToSource(placed, 11)?.time).toBe(4);
    expect(outputToSource(placed, 12)).toBeNull();
    expect(sourceToOutput(placed, "s1", 5)).toBe(3);
    // A removed time resumes at the next kept span.
    expect(sourceToOutput(placed, "s1", 3.5)).toBe(2);
    expect(sourceToOutput(placed, "s1", 9.5)).toBe(7);
  });

  it("lists the removed parts with what they held", () => {
    expect(gapsOf(roughCut, talk)).toEqual([
      { start: 0, end: 1 },
      { start: 3, end: 4 },
      { start: 9, end: 10 },
    ]);
    const words = [
      { text: "um", start: 3.1, end: 3.5, filler: true },
      { text: "Hello", start: 1.1, end: 1.6, filler: false },
    ];
    expect(gapLabel(words, { start: 3, end: 4 }, 10)).toBe("um");
    expect(gapLabel(null, { start: 0, end: 1 }, 10)).toBe("1.0s before speaking");
    expect(gapLabel(null, { start: 5, end: 5.6 }, 10)).toBe("0.6s pause");
    expect(gapLabel(words, { start: 1, end: 2 }, 10)).toBe("“Hello”");
    const retake = [
      { text: "so", start: 5.1, end: 5.3, filler: false, retake: true },
      { text: "today", start: 5.35, end: 5.7, filler: false, retake: true },
    ];
    expect(gapLabel(retake, { start: 5, end: 5.8 }, 10)).toBe("Retake “so today”");
  });

  it("moves an edge up to its neighbour and joins them there", () => {
    const longer = moveEdge(roughCut, talk, 0, "end", 3.5);
    expect(longer.kept["s1"]).toEqual([
      { start: 1, end: 3.5 },
      { start: 4, end: 9 },
    ]);
    const joined = moveEdge(roughCut, talk, 0, "end", 6);
    expect(joined.kept["s1"]).toEqual([{ start: 1, end: 9 }]);
    const floor = moveEdge(roughCut, talk, 0, "start", 2.99);
    expect(floor.kept["s1"]![0]!.start).toBeCloseTo(2.9);
    const past = moveEdge(roughCut, talk, 1, "end", 20);
    expect(past.kept["s1"]![1]!.end).toBe(10);
  });

  it("steps whole frames on the video's frame grid", () => {
    expect(stepFrames(1.01, talk, 1)).toBe(1.04);
    expect(stepFrames(1, talk, -10)).toBe(0.6);
    expect(stepFrames(1, broll, 3)).toBe(1.1);
  });

  it("restores, removes and reorders", () => {
    const restored = restoreGap(roughCut, "s1", { start: 3, end: 4 });
    expect(restored.kept["s1"]).toEqual([{ start: 1, end: 9 }]);
    const removed = removeSpan(roughCut, "s1", 0);
    expect(removed.kept["s1"]).toEqual([{ start: 4, end: 9 }]);
    expect(moveSource(roughCut, "s2", -1).order).toEqual(["s2", "s1"]);
    expect(moveSource(roughCut, "s2", 1)).toBe(roughCut);
  });

  it("lays the strip out to scale, folding removed parts when they are hidden", () => {
    const shown = layoutCut(roughCut, sources, 10, true);
    expect(shown.blocks[0]!.width).toBe(100);
    expect(shown.blocks[1]!.x).toBe(116);
    const folded = layoutCut(roughCut, sources, 10, false);
    expect(folded.blocks[0]!.width).toBe(70 + 3 * FOLDED_GAP_PX);
    expect(segmentAt(folded, 5)).toMatchObject({ kind: "gap", index: 0 });
    expect(segmentAt(folded, 15)).toMatchObject({ kind: "kept", index: 0 });
    expect(outputToX(folded, 0)).toBe(FOLDED_GAP_PX);
    expect(outputToX(folded, 2.5)).toBe(2 * FOLDED_GAP_PX + 25);
  });
});
