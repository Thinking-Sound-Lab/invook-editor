// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  captionPages,
  captionsItem,
  freshIds,
  pageAt,
  placeCaptionWords,
  placeZooms,
  planZooms,
  renderPlan,
  replaceCaptionText,
  setCaptions,
  setZooms,
  momentIn,
  soundTime,
  splitShift,
  motionValues,
  textDraft,
  zoomAt,
  zoomItems,
  type CaptionWord,
  type LayerTrack,
  type PlayedSpan,
  type ZoomDraft,
  type ZoomItem,
} from "./layer-math.js";
import {
  TimelineEditError,
  applyTimelineEdits,
  createTimeline,
  layerTracks,
  placeClips,
  timelineEditSchema,
  type Timeline,
} from "./timeline.js";

const sources = [
  { id: "a", durationSeconds: 20 },
  { id: "b", durationSeconds: 10 },
];

/** "one two three. four five six seven" said one word a second from 1 s. */
const words: CaptionWord[] = ["one", "two", "three.", "four", "five", "six", "seven"].map(
  (text, index) => ({ sourceId: "a", start: 1 + index, end: 1.8 + index, text }),
);

const zoom = (start: number, end: number, extra: Partial<ZoomDraft> = {}): ZoomDraft => ({
  kind: "zoom",
  sourceId: "a",
  start,
  end,
  scale: 1.2,
  x: 0.5,
  y: 0.4,
  motion: "punch",
  ...extra,
});

function played(timeline: Timeline): PlayedSpan[] {
  return placeClips(timeline).map((clip) => ({
    sourceId: clip.sourceId,
    in: clip.in,
    out: clip.out,
    outputStart: clip.outputStart,
    speed: clip.speed,
  }));
}

function textItemsOf(timeline: Parameters<typeof layerTracks>[0]) {
  return layerTracks(timeline)
    .flatMap((track) => track.items)
    .filter((item) => item.kind === "text");
}

describe("caption words", () => {
  it("land in the finished video's time and follow the cut", () => {
    const spans: PlayedSpan[] = [
      { sourceId: "a", in: 0.9, out: 2.9, outputStart: 0 },
      // "three." is cut out; the rest plays after it.
      { sourceId: "a", in: 3.9, out: 8, outputStart: 2 },
    ];
    const shown = placeCaptionWords(spans, words);
    expect(shown.map((word) => word.text)).toEqual(["one", "two", "four", "five", "six", "seven"]);
    expect(shown[0]).toMatchObject({ start: 0.1, end: 0.9 });
    expect(shown[2]).toMatchObject({ text: "four", start: 2.1, end: 2.9 });
  });

  it("show a word split by a cut once, in the clip that plays its middle", () => {
    const spans: PlayedSpan[] = [
      { sourceId: "a", in: 0, out: 1.5, outputStart: 0 },
      { sourceId: "a", in: 1.5, out: 3, outputStart: 1.5 },
    ];
    const shown = placeCaptionWords(spans, words);
    expect(shown.filter((word) => word.text === "one")).toHaveLength(1);
  });

  it("group into captions at a sentence end and when the preset is full", () => {
    const spans: PlayedSpan[] = [{ sourceId: "a", in: 0, out: 20, outputStart: 0 }];
    const shown = placeCaptionWords(spans, words);
    expect(captionPages(shown, "pop").map((page) => page.words.map((word) => word.text))).toEqual([
      ["one", "two", "three."],
      ["four", "five", "six"],
      ["seven"],
    ]);
    expect(captionPages(shown, "clean").map((page) => page.words.length)).toEqual([3, 4]);
  });

  it("start a new caption after a pause, and hold each until the next", () => {
    const spaced: CaptionWord[] = [
      { sourceId: "a", start: 0, end: 0.4, text: "hello" },
      { sourceId: "a", start: 2, end: 2.4, text: "again" },
    ];
    const pages = captionPages(
      placeCaptionWords([{ sourceId: "a", in: 0, out: 20, outputStart: 0 }], spaced),
      "clean",
    );
    expect(pages).toHaveLength(2);
    expect(pages[0]).toMatchObject({ start: 0, end: 0.9 });
    expect(pageAt(pages, 0.5)?.words[0]?.text).toBe("hello");
    expect(pageAt(pages, 1.5)).toBeNull();
    expect(pageAt(pages, 2.1)?.words[0]?.text).toBe("again");
  });

  it("start a new caption at a new take", () => {
    const shown = placeCaptionWords(
      [
        { sourceId: "a", in: 0.9, out: 2.9, outputStart: 0 },
        { sourceId: "b", in: 0, out: 1, outputStart: 2 },
      ],
      [...words, { sourceId: "b", start: 0.1, end: 0.5, text: "next" }],
    );
    expect(captionPages(shown, "clean").map((page) => page.words.map((word) => word.text))).toEqual(
      [["one", "two"], ["next"]],
    );
  });

  it("take new text over the time of the words they replace", () => {
    const next = replaceCaptionText(words, "a", 1, 2.8, "won too many");
    expect(next?.slice(0, 3).map((word) => word.text)).toEqual(["won", "too", "many"]);
    expect(next?.[0]?.start).toBe(1);
    expect(next?.[2]?.end).toBe(2.8);
    expect(next?.[3]?.text).toBe("three.");
    expect(replaceCaptionText(words, "a", 1, 1.8, "")?.[0]?.text).toBe("two");
    expect(replaceCaptionText(words, "b", 0, 1, "x")).toBeNull();
  });
});

describe("zooms", () => {
  const withIds = (drafts: ZoomDraft[]): ZoomItem[] =>
    drafts.map((draft, index) => ({ ...draft, id: `z${index + 1}` }));

  it("frame the picture over their span, a push easing in", () => {
    const zooms = withIds([zoom(2, 4), zoom(6, 10, { scale: 1.3, motion: "push" })]);
    const shown = placeZooms([{ sourceId: "a", in: 0, out: 20, outputStart: 0 }], zooms);
    expect(zoomAt(shown, 1).scale).toBe(1);
    expect(zoomAt(shown, 3).scale).toBe(1.2);
    expect(zoomAt(shown, 6.01).scale).toBeCloseTo(1, 2);
    expect(zoomAt(shown, 8).scale).toBeCloseTo(1.15, 5);
    expect(zoomAt(shown, 9.99).scale).toBeCloseTo(1.3, 2);
  });

  it("keep easing a push across a cut", () => {
    const zooms = withIds([zoom(0, 10, { scale: 1.4, motion: "push" })]);
    const shown = placeZooms(
      [
        { sourceId: "a", in: 0, out: 4, outputStart: 0 },
        { sourceId: "a", in: 6, out: 10, outputStart: 4 },
      ],
      zooms,
    );
    expect(shown).toHaveLength(2);
    // Output 4 s shows source 6 s, 60% of the way through the push.
    expect(zoomAt(shown, 4).scale).toBeCloseTo(1 + 0.4 * (1 - (-2 * 0.6 + 2) ** 3 / 2), 5);
  });

  it("auto zoom alternates the full frame and a punch-in from clip to clip", () => {
    const spans: PlayedSpan[] = [
      { sourceId: "a", in: 0, out: 3, outputStart: 0 },
      { sourceId: "a", in: 4, out: 6, outputStart: 3 },
      { sourceId: "a", in: 7, out: 9, outputStart: 5 },
      { sourceId: "b", in: 0, out: 2, outputStart: 7 },
    ];
    const zooms = planZooms(spans, null);
    expect(zooms.map((item) => [item.sourceId, item.start, item.end])).toEqual([
      ["a", 4, 6],
      ["b", 0, 2],
    ]);
    expect(zooms.every((item) => item.motion === "punch" && item.scale === 1.15)).toBe(true);
  });

  it("auto zoom splits a long clip at a sentence end", () => {
    const zooms = planZooms([{ sourceId: "a", in: 0, out: 12, outputStart: 0 }], words);
    // "three." ends at 3.8 s: the second beat, from there to the end, is zoomed.
    expect(zooms.map((item) => [item.start, item.end])).toEqual([[3.8, 12]]);
  });
});

describe("tracks and items", () => {
  it("make ids from the next free number", () => {
    expect(freshIds(["z1", "z3", "c1", "zz9"], "z", 2)).toEqual(["z4", "z5"]);
    expect(freshIds([], "t")).toEqual(["t1"]);
  });

  it("put captions and zooms on their own tracks, and drop tracks left empty", () => {
    let tracks: LayerTrack[] = setCaptions([], {
      kind: "captions",
      preset: "pop",
      position: 0.72,
      words,
    });
    tracks = setZooms(tracks, [zoom(4, 6), zoom(8, 9)]);
    expect(
      tracks.map((track) => [track.id, track.name, track.items.map((item) => item.id)]),
    ).toEqual([
      ["t1", "Captions", ["c1"]],
      ["t2", "Zoom", ["z1", "z2"]],
    ]);
    tracks = setCaptions(tracks, { ...captionsItem(tracks)!, preset: "clean" });
    expect(captionsItem(tracks)).toMatchObject({ id: "c1", preset: "clean" });
    tracks = setZooms(tracks, []);
    expect(tracks.map((track) => track.name)).toEqual(["Captions"]);
  });

  it("plan what to draw track by track, and move the picture for every zoom", () => {
    const tracks = setZooms(
      setCaptions([], { kind: "captions", preset: "pop", position: 0.72, words }),
      [zoom(2, 3)],
    );
    const plan = renderPlan([{ sourceId: "a", in: 0, out: 20, outputStart: 0 }], tracks);
    expect(plan.overlays.map((overlay) => overlay.item.id)).toEqual(["c1"]);
    const first = plan.overlays[0];
    expect(first?.kind === "captions" ? first.pages : []).toHaveLength(3);
    expect(plan.zooms.map((item) => item.id)).toEqual(["z1"]);
    expect(plan.tracks.map((row) => [row.overlays.length, row.zooms.length])).toEqual([
      [1, 0],
      [0, 1],
    ]);
  });
});

describe("layer edits", () => {
  it("add captions and zooms that survive edits to the cut", () => {
    let timeline = createTimeline(sources);
    timeline = applyTimelineEdits(
      timeline,
      [
        { op: "add_item", item: { kind: "captions", preset: "pop", position: 0.72, words } },
        { op: "add_item", item: { ...zoom(4, 6) } },
      ],
      sources,
    );
    timeline = applyTimelineEdits(
      timeline,
      [{ op: "remove_source_range", sourceId: "a", start: 3, end: 4 }],
      sources,
    );
    const tracks = layerTracks(timeline);
    expect(tracks.map((track) => track.name)).toEqual(["Captions", "Zoom"]);
    expect(captionsItem(tracks)?.words).toHaveLength(7);
    expect(zoomItems(tracks)[0]).toMatchObject({ id: "z1", start: 4, end: 6 });
    const shown = placeCaptionWords(played(timeline), captionsItem(tracks)!.words);
    expect(shown.map((word) => word.text)).not.toContain("three.");
  });

  it("update an item, fix a word, reorder tracks and remove them", () => {
    let timeline = applyTimelineEdits(
      createTimeline(sources),
      [
        { op: "add_item", item: { kind: "captions", preset: "clean", position: 0.72, words } },
        { op: "add_item", item: { ...zoom(1, 2) } },
      ],
      sources,
    );
    timeline = applyTimelineEdits(
      timeline,
      [
        { op: "update_item", id: "c1", changes: { preset: "highlight", position: 0.2 } },
        { op: "update_item", id: "z1", changes: { scale: 1.3, motion: "push" } },
        { op: "set_caption_text", sourceId: "a", start: 1, end: 1.8, text: "won" },
        { op: "move_track", trackId: "t2", to: 0 },
      ],
      sources,
    );
    let tracks = layerTracks(timeline);
    expect(tracks.map((track) => track.id)).toEqual(["t2", "t1"]);
    expect(captionsItem(tracks)).toMatchObject({ preset: "highlight", position: 0.2 });
    expect(captionsItem(tracks)?.words[0]?.text).toBe("won");
    expect(zoomItems(tracks)[0]).toMatchObject({ scale: 1.3, motion: "push" });
    timeline = applyTimelineEdits(
      timeline,
      [
        { op: "remove_items", ids: ["z1"] },
        { op: "remove_track", trackId: "t1" },
      ],
      sources,
    );
    tracks = layerTracks(timeline);
    expect(tracks).toEqual([]);
  });

  it("add text with its preset's place, follow the cut and change it", () => {
    let timeline = applyTimelineEdits(
      createTimeline(sources),
      [
        // As an agent sends it: the schema fills in the preset and the size.
        timelineEditSchema.parse({
          op: "add_item",
          item: { kind: "text", text: "3 tips", sourceId: "a", start: 2, end: 6 },
        }),
      ],
      sources,
    );
    expect(textItemsOf(timeline)).toEqual([
      {
        id: "x1",
        kind: "text",
        text: "3 tips",
        preset: "headline",
        sourceId: "a",
        start: 2,
        end: 6,
        x: 0.5,
        y: 0.3,
        scale: 1,
      },
    ]);
    timeline = applyTimelineEdits(
      timeline,
      [
        { op: "remove_source_range", sourceId: "a", start: 3, end: 4 },
        { op: "update_item", id: "x1", changes: { text: "Three tips", preset: "lower-third" } },
      ],
      sources,
    );
    const plan = renderPlan(played(timeline), layerTracks(timeline));
    const text = plan.overlays[0];
    expect(text?.kind).toBe("text");
    // The cut takes 3-4 s out of the text's span: it plays in two parts.
    expect(
      text?.kind === "text" ? text.pieces.map((piece) => [piece.outputStart, piece.outputEnd]) : [],
    ).toEqual([
      [2, 3],
      [3, 5],
    ]);
    expect(text?.item).toMatchObject({ text: "Three tips", preset: "lower-third" });
    expect(() =>
      applyTimelineEdits(
        timeline,
        [{ op: "update_item", id: "x1", changes: { scale: 3 } }],
        sources,
      ),
    ).toThrow();
  });

  it("add a picture that follows its words, and music pinned to the finished video", () => {
    let timeline = applyTimelineEdits(
      createTimeline(sources),
      [
        // As an agent sends them: the schema fills in the layout, box and volume.
        timelineEditSchema.parse({
          op: "add_item",
          item: { kind: "image", assetId: "ast_1", sourceId: "a", start: 2, end: 6 },
        }),
        timelineEditSchema.parse({
          op: "add_item",
          item: { kind: "audio", assetId: "ast_2", name: "Song", at: 1, length: 100 },
        }),
      ],
      sources,
    );
    const tracks = layerTracks(timeline);
    expect(tracks.map((track) => track.name)).toEqual(["Overlays", "Audio"]);
    expect(tracks[0]!.items[0]).toMatchObject({ id: "i1", layout: "top", scale: 0.7 });
    expect(tracks[1]!.items[0]).toMatchObject({ id: "a1", volume: 0.3, from: 0 });
    // Cutting 3-4 s out of take a: the picture follows its words, the music keeps its time.
    timeline = applyTimelineEdits(
      timeline,
      [{ op: "remove_source_range", sourceId: "a", start: 3, end: 4 }],
      sources,
    );
    const plan = renderPlan(played(timeline), layerTracks(timeline));
    const picture = plan.overlays.find((overlay) => overlay.kind === "image");
    expect(picture?.kind === "image" && picture.pieces.map((piece) => piece.outputStart)).toEqual([
      2, 3,
    ]);
    // The music is cut short at the end of the video: 29 s long now.
    expect(plan.sounds.map((sound) => [sound.outputStart, sound.outputEnd])).toEqual([[1, 29]]);
    expect(soundTime(plan.sounds[0]!, 11)).toBe(10);
    expect(soundTime(plan.sounds[0]!, 0.5)).toBeNull();
    // Under a 50/50 the speaker moves down; not before or after it.
    expect(splitShift(plan.overlays, 2.5)).toBeCloseTo(0.35);
    expect(splitShift(plan.overlays, 8)).toBeNull();
    timeline = applyTimelineEdits(
      timeline,
      [{ op: "update_item", id: "i1", changes: { layout: "box", scale: 0.4 } }],
      sources,
    );
    expect(
      splitShift(renderPlan(played(timeline), layerTracks(timeline)).overlays, 2.5),
    ).toBeNull();
    expect(() =>
      applyTimelineEdits(
        timeline,
        [{ op: "update_item", id: "a1", changes: { volume: 2 } }],
        sources,
      ),
    ).toThrow(TimelineEditError);
  });

  it("make a text draft at the preset's place", () => {
    expect(textDraft("Hi", "lower-third", { sourceId: "a", start: 1, end: 3.5 })).toMatchObject({
      x: 0.07,
      y: 0.8,
      scale: 1,
    });
  });

  it("add motion code with its settings, and change their values", () => {
    const code =
      "function draw(ctx, frame) { ctx.fillRect(0, 0, frame.width * frame.progress, 8); }";
    let timeline = applyTimelineEdits(
      createTimeline(sources),
      [
        timelineEditSchema.parse({
          op: "add_item",
          item: {
            kind: "motion",
            name: "Progress bar",
            code,
            params: [
              { key: "color", label: "Colour", type: "color", value: "#dd41c6" },
              { key: "height", label: "Height", type: "number", value: 8, min: 2, max: 40 },
            ],
            sourceId: "a",
            start: 1,
            end: 9,
          },
        }),
      ],
      sources,
    );
    const tracks = layerTracks(timeline);
    expect(tracks.map((track) => [track.name, track.items.map((item) => item.id)])).toEqual([
      ["Motion", ["m1"]],
    ]);
    timeline = applyTimelineEdits(
      timeline,
      [{ op: "update_item", id: "m1", changes: { values: { color: "#00ff00", height: 99 } } }],
      sources,
    );
    const motion = layerTracks(timeline)[0]?.items[0];
    expect(motion?.kind === "motion" ? motionValues(motion.params) : null).toEqual({
      color: "#00ff00",
      height: 40,
    });
    expect(() =>
      applyTimelineEdits(
        timeline,
        [{ op: "update_item", id: "m1", changes: { values: { size: 3 } } }],
        sources,
      ),
    ).toThrow(/no setting called size/);
    expect(() =>
      timelineEditSchema.parse({
        op: "add_item",
        item: { kind: "motion", name: "x", code: "ctx.fill()", sourceId: "a", start: 0, end: 1 },
      }),
    ).toThrow(/function draw/);
  });

  it("time a piece-placed item by how long it has been on screen", () => {
    const pieces = [
      { outputStart: 0, outputEnd: 2, sourceAt: 0 },
      { outputStart: 5, outputEnd: 6, sourceAt: 3 },
    ];
    expect(momentIn(pieces, 1)).toEqual({ t: 1, duration: 3 });
    expect(momentIn(pieces, 5.5)).toEqual({ t: 2.5, duration: 3 });
    expect(momentIn(pieces, 3)).toBeNull();
  });

  it("replace a whole track, as the editor saves it", () => {
    const timeline = applyTimelineEdits(
      createTimeline(sources),
      [
        {
          op: "set_track",
          track: { id: "t1", name: "Zoom", items: [{ ...zoom(1, 2), id: "z1" }] },
        },
      ],
      sources,
    );
    expect(layerTracks(timeline)).toEqual([
      { id: "t1", kind: "layer", name: "Zoom", items: [{ ...zoom(1, 2), id: "z1" }] },
    ]);
  });

  it("fill in a new item's defaults and refuse edits that cannot apply", () => {
    const parsed = timelineEditSchema.parse({
      op: "add_item",
      item: { kind: "zoom", sourceId: "a", start: 1, end: 2 },
    });
    expect(parsed).toMatchObject({ item: { scale: 1.15, x: 0.5, y: 0.4, motion: "punch" } });
    const timeline = createTimeline(sources);
    expect(() =>
      applyTimelineEdits(timeline, [{ op: "update_item", id: "c1", changes: {} }], sources),
    ).toThrow(TimelineEditError);
    expect(() =>
      applyTimelineEdits(
        timeline,
        [{ op: "add_item", item: { ...zoom(1, 2), sourceId: "c" } }],
        sources,
      ),
    ).toThrow(/no source video called c/);
    expect(() =>
      applyTimelineEdits(
        timeline,
        [
          { op: "add_item", item: { ...zoom(1, 2), id: "z1" } },
          { op: "add_item", item: { ...zoom(3, 4), id: "z1" } },
        ],
        sources,
      ),
    ).toThrow(/already on the timeline/);
  });
});
