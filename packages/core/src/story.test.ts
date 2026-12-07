// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { planFirstDraft } from "./cut-words.js";
import { planStoryCut, type StorySource } from "./story.js";

/** "Here is the tip. First, a hook." with a half-second pause between the sentences. */
const talk: StorySource = {
  id: "s1",
  durationSeconds: 5,
  transcript: {
    words: [
      { text: "Here", start: 0.5, end: 0.7 },
      { text: "is", start: 0.75, end: 0.85 },
      { text: "the", start: 0.9, end: 1.0 },
      { text: "tip.", start: 1.05, end: 1.4 },
      { text: "First,", start: 1.9, end: 2.3 },
      { text: "a", start: 2.35, end: 2.4 },
      { text: "hook.", start: 2.45, end: 2.9 },
    ],
  },
};

describe("planStoryCut", () => {
  it("plays each source tight, in the order given, when there is no story order", () => {
    const second: StorySource = { ...talk, id: "s2" };
    const cut = planStoryCut([talk, second]);
    const spans = planFirstDraft(talk.transcript, talk.durationSeconds).spans;
    expect(cut.clips).toEqual([
      ...spans.map((span) => ({ sourceId: "s1", ...span })),
      ...spans.map((span) => ({ sourceId: "s2", ...span })),
    ]);
    expect(cut.reordered).toBe(false);
    expect(cut.kept["s2"]).toEqual(spans);
  });

  it("moves a sentence to the front and plays the rest after it", () => {
    const cut = planStoryCut(
      [talk],
      [
        { sourceId: "s1", word: 4 },
        { sourceId: "s1", word: 0 },
      ],
    );
    expect(cut.clips).toEqual([
      { sourceId: "s1", start: 1.88, end: 2.94 },
      { sourceId: "s1", start: 0.48, end: 1.44 },
    ]);
    expect(cut.reordered).toBe(true);
    expect(cut.kept["s1"]).toEqual([
      { start: 0.48, end: 1.44 },
      { start: 1.88, end: 2.94 },
    ]);
  });

  it("splits speech without a pause where the order jumps, so no sound plays twice", () => {
    // "tip." ends at 1.4 and "First," starts at 1.45: one span until the order moves it.
    const close: StorySource = {
      ...talk,
      transcript: {
        words: talk.transcript.words.map((word, index) =>
          index >= 4 ? { ...word, start: word.start - 0.45, end: word.end - 0.45 } : word,
        ),
      },
    };
    expect(planFirstDraft(close.transcript, close.durationSeconds).spans).toHaveLength(1);
    const cut = planStoryCut(
      [close],
      [
        { sourceId: "s1", word: 4 },
        { sourceId: "s1", word: 0 },
      ],
    );
    // The 0.05s between the words splits 2:1, in proportion to the tail and lead padding.
    expect(cut.clips).toEqual([
      { sourceId: "s1", start: 1.433, end: 2.49 },
      { sourceId: "s1", start: 0.48, end: 1.433 },
    ]);
  });

  it("keeps pieces that still follow each other as one stretch", () => {
    const listed = planStoryCut(
      [talk],
      [
        { sourceId: "s1", word: 0 },
        { sourceId: "s1", word: 2 },
        { sourceId: "s1", word: 4 },
      ],
    );
    expect(listed.clips).toEqual(planStoryCut([talk]).clips);
    expect(listed.reordered).toBe(false);
  });

  it("plays the better take from another recording and drops the first one", () => {
    const retake: StorySource = { ...talk, id: "s2", durationSeconds: 4 };
    const cut = planStoryCut(
      [{ ...talk, retakes: [{ from: 0, to: 6, note: "better take in s2" }] }, retake],
      [{ sourceId: "s2", word: 0 }],
    );
    expect(cut.clips.map((clip) => clip.sourceId)).toEqual(["s2", "s2"]);
    expect(cut.kept["s1"]).toEqual([]);
    expect(cut.reordered).toBe(false);
  });

  it("puts back the speech an order leaves out, where it was recorded", () => {
    const other: StorySource = { ...talk, id: "s2" };
    const cut = planStoryCut(
      [talk, other],
      [
        // Only the second sentence of s1 is listed, and s2 is never named.
        { sourceId: "s1", word: 4 },
        { sourceId: "s9", word: 0 },
        { sourceId: "s1", word: 99 },
        { sourceId: "s1", word: 4 },
      ],
    );
    expect(cut.clips.map((clip) => `${clip.sourceId} ${clip.start}`)).toEqual([
      "s1 0.48",
      "s1 1.88",
      "s2 0.48",
      "s2 1.88",
    ]);
    expect(cut.reordered).toBe(false);
  });

  it("keeps a take the order never names where it was recorded", () => {
    // Retakes were not cut, but the model left take 1 out of its order as a retake.
    const second: StorySource = { ...talk, id: "s2" };
    const cut = planStoryCut([talk, second], [{ sourceId: "s2", word: 0 }]);
    expect(cut.clips.map((clip) => clip.sourceId)).toEqual(["s1", "s1", "s2", "s2"]);
    expect(cut.reordered).toBe(false);
  });

  it("leaves out a source with no words", () => {
    const silent: StorySource = { id: "s2", durationSeconds: 3, transcript: { words: [] } };
    const cut = planStoryCut([silent, talk]);
    expect(cut.clips.every((clip) => clip.sourceId === "s1")).toBe(true);
    expect(cut.kept["s2"]).toEqual([]);
  });
});
