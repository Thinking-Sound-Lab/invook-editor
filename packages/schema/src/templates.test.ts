// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { allItems, type CaptionWord, type PlayedSpan } from "./layer-math.js";
import { applyTemplate } from "./templates.js";

const words: CaptionWord[] = ["Three", "ways", "to", "film", "better.", "First", "light."].map(
  (text, index) => ({ sourceId: "s1", start: 1 + index * 0.5, end: 1.4 + index * 0.5, text }),
);

// The cut keeps every word, with a join between "better." and "First".
const spans: PlayedSpan[] = [
  { sourceId: "s1", in: 0.9, out: 3.45, outputStart: 0 },
  { sourceId: "s1", in: 3.5, out: 4.5, outputStart: 2.55 },
  { sourceId: "s2", in: 0, out: 6, outputStart: 3.55 },
];

describe("templates", () => {
  it("Bold lays out captions, zooms, a hook and a call to action", () => {
    const tracks = applyTemplate({ template: "bold", spans, words });
    expect(tracks.map((track) => track.name)).toEqual(["Captions", "Zoom", "Text", "Motion"]);
    const items = allItems(tracks);
    expect(items.find((item) => item.kind === "captions")).toMatchObject({ preset: "pop" });
    expect(items.filter((item) => item.kind === "zoom").length).toBeGreaterThan(0);
    // The hook stops at the first sentence end and drops its full stop.
    expect(items.find((item) => item.kind === "text")).toMatchObject({
      text: "Three ways to film better",
      preset: "headline",
      sourceId: "s1",
      start: 1,
    });
    // The call to action sits on the last 3.5 s of the last clip.
    expect(items.find((item) => item.kind === "motion")).toMatchObject({
      name: "Call to action",
      sourceId: "s2",
      start: 2.5,
      end: 6,
    });
  });

  it("Clean puts the given name in a lower third, and Story pushes every zoom", () => {
    const clean = allItems(
      applyTemplate({ template: "clean", spans, words, name: "Ada Lovelace" }),
    );
    expect(clean.find((item) => item.kind === "text")).toMatchObject({
      text: "Ada Lovelace",
      preset: "lower-third",
      start: 0.9,
      end: 4.9,
    });
    const story = allItems(applyTemplate({ template: "story", spans, words }));
    const zooms = story.filter((item) => item.kind === "zoom");
    expect(zooms.length).toBeGreaterThan(0);
    expect(zooms.every((item) => item.kind === "zoom" && item.motion === "push")).toBe(true);
  });

  it("make no captions or hook without words, and unique ids", () => {
    const tracks = applyTemplate({ template: "bold", spans, words: null });
    const items = allItems(tracks);
    expect(items.some((item) => item.kind === "captions" || item.kind === "text")).toBe(false);
    expect(new Set(items.map((item) => item.id)).size).toBe(items.length);
  });
});
