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
  layoutCut,
  pinchAnchor,
  moveEdge,
  moveStretch,
  outputToSource,
  outputToX,
  placeCut,
  removeSpan,
  restoreGap,
  segmentAt,
  sourceToOutput,
  splitSpan,
  stepFrames,
  stretchPlace,
  stretchesOf,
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

  it("splits a piece so each part can be trimmed or removed alone", () => {
    const split = splitSpan(roughCut, "s1", 6)!;
    expect(split.kept["s1"]).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 6 },
      { start: 6, end: 9 },
    ]);
    // The parts touch, so the finished video is unchanged...
    expect(cutDuration(split)).toBe(cutDuration(roughCut));
    expect(gapsOf(split, talk)).toEqual(gapsOf(roughCut, talk));
    // ...and saved clips read back joined, as the server joins them, since they play the same.
    expect(cutFromClips(sources, clipsFromCut(split)).kept["s1"]).toHaveLength(2);
    // Removing one part leaves the other.
    expect(removeSpan(split, "s1", 2).kept["s1"]).toEqual([
      { start: 1, end: 3 },
      { start: 4, end: 6 },
    ]);
    // Trimming next to the split does not join the parts back.
    expect(moveEdge(split, talk, 1, "end", 7).kept["s1"]).toHaveLength(3);
    // Too near an edge, or outside a piece: nothing to split.
    expect(splitSpan(roughCut, "s1", 4.05)).toBeNull();
    expect(splitSpan(roughCut, "s1", 3.5)).toBeNull();
    // Restoring the cut before the split joins only that cut.
    expect(restoreGap(split, "s1", { start: 3, end: 4 }).kept["s1"]).toEqual([
      { start: 1, end: 6 },
      { start: 6, end: 9 },
    ]);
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
    // In recorded order each video is one stretch, so moving a piece moves its video.
    expect(moveStretch(roughCut, "s2", 0, -1).order).toEqual(["s2", "s1"]);
    expect(moveStretch(roughCut, "s2", 0, 1)).toBe(roughCut);
  });

  it("lays the strip out to scale, folding removed parts when they are hidden", () => {
    const shown = layoutCut(roughCut, sources, 10, true);
    for (const visible of [true, false]) {
      const base = layoutCut(roughCut, sources, 5, visible);
      const target = layoutCut(roughCut, sources, 60, visible);
      for (const time of [0.3, 2.5, 5]) {
        const anchor = pinchAnchor(base, outputToX(base, time));
        expect(anchor(target)).toBeCloseTo(outputToX(target, time));
      }
    }
    expect(shown.blocks[0]!.width).toBe(100);
    expect(shown.blocks[1]!.x).toBe(116);
    const folded = layoutCut(roughCut, sources, 10, false);
    expect(folded.blocks[0]!.width).toBe(70 + 3 * FOLDED_GAP_PX);
    expect(segmentAt(folded, 5)).toMatchObject({ kind: "gap", index: 0 });
    expect(segmentAt(folded, 15)).toMatchObject({ kind: "kept", index: 0 });
    expect(outputToX(folded, 0)).toBe(FOLDED_GAP_PX);
    expect(outputToX(folded, 2.5)).toBe(2 * FOLDED_GAP_PX + 25);
  });

  describe("in story order", () => {
    // The rough cut moved 6-8s of the talk (a hook) to the front.
    const story = cutFromClips(sources, [
      { sourceId: "s1", in: 6, out: 8 },
      { sourceId: "s1", in: 1, out: 3 },
      { sourceId: "s1", in: 4, out: 5.5 },
      { sourceId: "s2", in: 0, out: 4 },
    ]);

    it("keeps the order, never plays a sound twice, and joins pieces that continue", () => {
      expect(clipsFromCut(story).map((clip) => clip.in)).toEqual([6, 1, 4, 0]);
      expect(story.kept["s1"]).toEqual([
        { start: 1, end: 3 },
        { start: 4, end: 5.5 },
        { start: 6, end: 8 },
      ]);
      const twice = cutFromClips(sources, [
        { sourceId: "s1", in: 2, out: 6 },
        { sourceId: "s1", in: 0, out: 3 },
        { sourceId: "s1", in: 6, out: 7 },
      ]);
      // 0-3 loses the 2-3 already played; 6-7 continues 2-6 but does not play next to it.
      expect(clipsFromCut(twice).map((clip) => [clip.in, clip.out])).toEqual([
        [2, 6],
        [0, 2],
        [6, 7],
      ]);
      const next = cutFromClips(sources, [
        { sourceId: "s1", in: 2, out: 6 },
        { sourceId: "s1", in: 6, out: 7 },
      ]);
      expect(clipsFromCut(next)).toEqual([{ sourceId: "s1", in: 2, out: 7 }]);
    });

    it("maps time through pieces that play out of order", () => {
      const placed = placeCut(story);
      expect(placed.map((span) => span.index)).toEqual([2, 0, 1, 0]);
      expect(sourceToOutput(placed, "s1", 7)).toBe(1);
      expect(sourceToOutput(placed, "s1", 2)).toBe(3);
      // Removed time resumes where the video's next span plays, wherever that is.
      expect(sourceToOutput(placed, "s1", 5.8)).toBe(0);
      expect(sourceToOutput(placed, "s1", 9)).toBe(2);
    });

    it("splits the strip into stretches, each removed part beside the piece it follows", () => {
      expect(stretchesOf(story).map((stretch) => stretch.length)).toEqual([1, 2, 1]);
      const layout = layoutCut(story, sources, 10, true);
      expect(layout.blocks.map((block) => [block.sourceId, block.take])).toEqual([
        ["s1", 1],
        ["s1", 1],
        ["s2", 2],
      ]);
      const parts = (index: number) =>
        layout.blocks[index]!.segments.map((segment) => `${segment.kind} ${segment.start}`);
      expect(parts(0)).toEqual(["kept 6", "gap 8"]);
      expect(parts(1)).toEqual(["gap 0", "kept 1", "gap 3", "kept 4", "gap 5.5"]);
      expect(layout.blocks[1]!.x).toBe(20 + 20 + 16);
    });

    it("trims up to the video's neighbouring spans and restores beside the piece before", () => {
      // The end of 4-5.5 stops at the hook, which plays elsewhere, without joining it.
      const trimmed = moveEdge(story, talk, 1, "end", 7);
      expect(trimmed.kept["s1"]).toEqual([
        { start: 1, end: 3 },
        { start: 4, end: 6 },
        { start: 6, end: 8 },
      ]);
      expect(clipsFromCut(trimmed)).toHaveLength(4);
      const restored = restoreGap(story, "s1", { start: 5.5, end: 6 });
      expect(clipsFromCut(restored).map((clip) => [clip.in, clip.out])).toEqual([
        [6, 8],
        [1, 3],
        [4, 6],
        [0, 4],
      ]);
    });

    it("moves a stretch, and lays out a video that plays nothing at the end", () => {
      const hookLater = moveStretch(story, "s1", 2, 1);
      expect(clipsFromCut(hookLater).map((clip) => clip.in)).toEqual([1, 4, 6, 0]);
      expect(stretchPlace(hookLater, "s1", 2)).toBe(0);
      expect(stretchesOf(hookLater)).toHaveLength(2);
      const dropped = cutFromClips(sources, [{ sourceId: "s2", in: 0, out: 4 }]);
      const layout = layoutCut(dropped, sources, 10, true);
      expect(layout.blocks.map((block) => block.sourceId)).toEqual(["s2", "s1"]);
      expect(layout.blocks[1]!.segments).toMatchObject([{ kind: "gap", start: 0, end: 10 }]);
      expect(restoreGap(dropped, "s1", { start: 0, end: 10 }).order).toEqual(["s2", "s1"]);
    });
  });
});
