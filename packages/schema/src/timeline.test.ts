// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  TimelineEditError,
  appendSource,
  applyTimelineEdits,
  createTimeline,
  outputToSource,
  placeClips,
  timelineDuration,
  timelineEditSchema,
  videoClips,
  type Timeline,
} from "./timeline.js";

const sources = [
  { id: "a", durationSeconds: 10 },
  { id: "b", durationSeconds: 6 },
];

function spans(timeline: Timeline) {
  return videoClips(timeline).map((clip) => [clip.sourceId, clip.in, clip.out]);
}

describe("timeline", () => {
  it("starts with every source in full, in order", () => {
    const timeline = createTimeline(sources);
    expect(spans(timeline)).toEqual([
      ["a", 0, 10],
      ["b", 0, 6],
    ]);
    expect(timelineDuration(timeline)).toBe(16);
    expect(timeline.revision).toBe(0);
  });

  it("plays clips at a speed, through every edit", () => {
    const fast = applyTimelineEdits(
      createTimeline(sources),
      [{ op: "set_speed", speed: 2, sourceId: "a", start: 4, end: 8 }],
      sources,
    );
    expect(videoClips(fast).map((clip) => [clip.sourceId, clip.in, clip.out, clip.speed])).toEqual([
      ["a", 0, 4, undefined],
      ["a", 4, 8, 2],
      ["a", 8, 10, undefined],
      ["b", 0, 6, undefined],
    ]);
    // 4 s at 2x plays 2 s, so the cut is 2 s shorter, and output time maps through it.
    expect(timelineDuration(fast)).toBe(14);
    expect(outputToSource(fast, 5)).toEqual({ sourceId: "a", sourceTime: 6 });
    expect(outputToSource(fast, 7)).toEqual({ sourceId: "a", sourceTime: 9 });
    // Removing output time inside the fast clip removes twice as much source.
    const trimmed = applyTimelineEdits(
      fast,
      [{ op: "remove_output_range", start: 4, end: 5 }],
      sources,
    );
    expect(spans(trimmed).slice(0, 3)).toEqual([
      ["a", 0, 4],
      ["a", 6, 8],
      ["a", 8, 10],
    ]);
    // Back at one speed, neighbours join again.
    const all = applyTimelineEdits(fast, [{ op: "set_speed", speed: 1 }], sources);
    expect(spans(all)).toEqual([
      ["a", 0, 10],
      ["b", 0, 6],
    ]);
    expect(() =>
      applyTimelineEdits(fast, [{ op: "set_speed", speed: 1.5, start: 1 }], sources),
    ).toThrow("sourceId");
    expect(timelineEditSchema.safeParse({ op: "set_speed", speed: 4 }).success).toBe(false);
  });

  it("keeps spans of one source where that source was", () => {
    const next = applyTimelineEdits(
      createTimeline(sources),
      [
        {
          op: "keep_source_spans",
          sourceId: "a",
          spans: [
            { start: 5, end: 7 },
            { start: 1, end: 2 },
            { start: 1.5, end: 3 },
          ],
        },
      ],
      sources,
    );
    expect(spans(next)).toEqual([
      ["a", 1, 3],
      ["a", 5, 7],
      ["b", 0, 6],
    ]);
    expect(next.revision).toBe(1);
  });

  it("removes a source range, splitting the clip around it", () => {
    const next = applyTimelineEdits(
      createTimeline(sources),
      [{ op: "remove_source_range", sourceId: "a", start: 2, end: 4 }],
      sources,
    );
    expect(spans(next)).toEqual([
      ["a", 0, 2],
      ["a", 4, 10],
      ["b", 0, 6],
    ]);
  });

  it("restores a removed range beside its neighbours and rejoins the clip", () => {
    const timeline = createTimeline(sources);
    const cut = applyTimelineEdits(
      timeline,
      [{ op: "remove_source_range", sourceId: "a", start: 2, end: 4 }],
      sources,
    );
    const back = applyTimelineEdits(
      cut,
      [{ op: "restore_source_range", sourceId: "a", start: 2.5, end: 4 }],
      sources,
    );
    expect(spans(back)).toEqual([
      ["a", 0, 2],
      ["a", 2.5, 10],
      ["b", 0, 6],
    ]);
  });

  it("removes an output range that spans two clips", () => {
    const next = applyTimelineEdits(
      createTimeline(sources),
      [{ op: "remove_output_range", start: 9, end: 11 }],
      sources,
    );
    expect(spans(next)).toEqual([
      ["a", 0, 9],
      ["b", 1, 6],
    ]);
    expect(timelineDuration(next)).toBe(14);
  });

  it("maps an output time back to the source frame", () => {
    const next = applyTimelineEdits(
      createTimeline(sources),
      [{ op: "remove_source_range", sourceId: "a", start: 2, end: 4 }],
      sources,
    );
    expect(placeClips(next).map((clip) => [clip.outputStart, clip.outputEnd])).toEqual([
      [0, 2],
      [2, 8],
      [8, 14],
    ]);
    expect(outputToSource(next, 2.5)).toEqual({ sourceId: "a", sourceTime: 4.5 });
    expect(outputToSource(next, 9)).toEqual({ sourceId: "b", sourceTime: 1 });
    expect(outputToSource(next, 20)).toBeNull();
  });

  it("drops slivers and clamps an end past the source", () => {
    const next = applyTimelineEdits(
      createTimeline(sources),
      [
        {
          op: "set_clips",
          clips: [
            { sourceId: "b", in: 1, out: 99 },
            { sourceId: "a", in: 3, out: 3.01 },
          ],
        },
      ],
      sources,
    );
    expect(spans(next)).toEqual([["b", 1, 6]]);
  });

  it("refuses an unknown source, a backwards range, and an empty result", () => {
    const timeline = createTimeline(sources);
    expect(() =>
      applyTimelineEdits(
        timeline,
        [{ op: "remove_source_range", sourceId: "z", start: 0, end: 1 }],
        sources,
      ),
    ).toThrow(TimelineEditError);
    expect(() =>
      applyTimelineEdits(timeline, [{ op: "remove_output_range", start: 4, end: 2 }], sources),
    ).toThrow("The end time has to be after the start time.");
    expect(() =>
      applyTimelineEdits(timeline, [{ op: "remove_output_range", start: 0, end: 16 }], sources),
    ).toThrow("nothing on the timeline");
  });

  it("validates edits from an agent", () => {
    expect(
      timelineEditSchema.safeParse({ op: "remove_output_range", start: 1, end: 2 }).success,
    ).toBe(true);
    expect(timelineEditSchema.safeParse({ op: "explode" }).success).toBe(false);
  });

  it("starts a timeline from the first upload and appends later ones", () => {
    const first = appendSource(null, { id: "a", durationSeconds: 4 });
    expect(spans(first)).toEqual([["a", 0, 4]]);
    const second = appendSource(first, { id: "b", durationSeconds: 2 });
    expect(spans(second)).toEqual([
      ["a", 0, 4],
      ["b", 0, 2],
    ]);
    expect(second.revision).toBe(1);
    expect(() => appendSource(second, { id: "a", durationSeconds: 4 })).toThrow("already");
  });
});
