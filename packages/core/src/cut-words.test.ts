// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { labelSpeech, planFirstDraft } from "./cut-words.js";

describe("first draft from word times", () => {
  it("keeps the spoken words and leaves silence, um, you know, and the air gap out", () => {
    const draft = planFirstDraft(
      {
        words: [
          { text: "um", start: 0.5, end: 0.8 },
          { text: "hello", start: 1.0, end: 1.4 },
          { text: "you", start: 2.4, end: 2.7 },
          { text: "know", start: 2.75, end: 3.0 },
          { text: "there", start: 3.6, end: 4.0 },
        ],
      },
      5,
    );
    expect(draft.spans).toEqual([
      { start: 0.98, end: 1.44 },
      { start: 3.58, end: 4.04 },
    ]);
  });

  it("drops a retake's words with the air around them, and marks them", () => {
    // "so today I want, so today I want to show you": the first attempt goes.
    const transcript = {
      words: [
        { text: "so", start: 0.5, end: 0.7 },
        { text: "today", start: 0.75, end: 1.1 },
        { text: "I", start: 1.15, end: 1.25 },
        { text: "want", start: 1.3, end: 1.5 },
        { text: "so", start: 2.2, end: 2.4 },
        { text: "today", start: 2.45, end: 2.8 },
        { text: "I", start: 2.85, end: 2.95 },
        { text: "want", start: 3.0, end: 3.2 },
        { text: "to", start: 3.25, end: 3.35 },
        { text: "show", start: 3.4, end: 3.7 },
        { text: "you", start: 3.75, end: 4.0 },
      ],
    };
    const retakes = [{ from: 0, to: 3, note: "said again" }];
    expect(planFirstDraft(transcript, 5, { retakes }).spans).toEqual([{ start: 2.18, end: 4.04 }]);
    const tokens = labelSpeech(transcript, retakes);
    expect(tokens.filter((token) => token.retake).map((token) => token.text)).toEqual([
      "so",
      "today",
      "I",
      "want",
    ]);
    expect(tokens[4]?.retake).toBeUndefined();
  });

  it("closes every pause over 0.12s, so the next word starts as the last one ends", () => {
    const draft = planFirstDraft(
      {
        words: [
          { text: "one", start: 0.5, end: 0.8 },
          // 0.1s: the breath inside a sentence stays.
          { text: "two.", start: 0.9, end: 1.3 },
          // 0.3s between sentences: down to 0.06s of air at the join.
          { text: "Three", start: 1.6, end: 2.0 },
        ],
      },
      3,
    );
    expect(draft.spans).toEqual([
      { start: 0.48, end: 1.34 },
      { start: 1.58, end: 2.04 },
    ]);
    const [first, second] = draft.spans;
    // At the join the air is the tail of "two." (0.04s) and the lead of "Three" (0.02s).
    expect(Math.round((first!.end - 1.3 + (1.6 - second!.start)) * 1000) / 1000).toBe(0.06);
  });

  it("keeps like when it sits inside a tight phrase", () => {
    const draft = planFirstDraft(
      {
        words: [
          { text: "I", start: 0.2, end: 0.4 },
          { text: "like", start: 0.45, end: 0.7 },
          { text: "this", start: 0.75, end: 1.1 },
        ],
      },
      1.5,
    );
    expect(draft.spans).toEqual([{ start: 0.18, end: 1.14 }]);
  });

  it("keeps a tight leading like and a tight trailing like", () => {
    const leading = planFirstDraft(
      {
        words: [
          { text: "like", start: 0.2, end: 0.5 },
          { text: "this", start: 0.55, end: 0.9 },
        ],
      },
      1.2,
    );
    expect(leading.spans).toEqual([{ start: 0.18, end: 0.94 }]);

    const trailing = planFirstDraft(
      {
        words: [
          { text: "I", start: 0.2, end: 0.4 },
          { text: "like", start: 0.45, end: 0.7 },
        ],
      },
      1,
    );
    expect(trailing.spans).toEqual([{ start: 0.18, end: 0.74 }]);
  });

  it("drops like when a pause sets it apart from the words on both sides", () => {
    const draft = planFirstDraft(
      {
        words: [
          { text: "go", start: 0.1, end: 0.4 },
          { text: "like", start: 1.0, end: 1.3 },
          { text: "now", start: 2.0, end: 2.3 },
        ],
      },
      2.6,
    );
    expect(draft.spans).toEqual([
      { start: 0.08, end: 0.44 },
      { start: 1.98, end: 2.34 },
    ]);
  });

  it("keeps you and know when a long gap separates them", () => {
    const draft = planFirstDraft(
      {
        words: [
          { text: "you", start: 0.2, end: 0.5 },
          { text: "know", start: 2.0, end: 2.4 },
        ],
      },
      3,
    );
    expect(draft.spans).toEqual([
      { start: 0.18, end: 0.54 },
      { start: 1.98, end: 2.44 },
    ]);
  });

  it("keeps the content word when one token mixes a filler with speech", () => {
    const draft = planFirstDraft({ words: [{ text: "um hello", start: 0.2, end: 1.2 }] }, 1.5);
    expect(draft.spans).toEqual([{ start: 0.7, end: 1.24 }]);
  });

  it("keeps a non-Latin transcript as speech", () => {
    const draft = planFirstDraft({ words: [{ text: "नमस्ते", start: 0.4, end: 1.0 }] }, 1.5);
    expect(draft.spans).toEqual([{ start: 0.38, end: 1.04 }]);
  });

  it("drops the silence after the last word", () => {
    const draft = planFirstDraft({ words: [{ text: "hello", start: 0, end: 0.5 }] }, 2);
    expect(draft.spans).toEqual([{ start: 0, end: 0.54 }]);
  });

  it("refuses a transcript that is only filler", () => {
    expect(() => planFirstDraft({ words: [{ text: "um", start: 0.2, end: 0.5 }] }, 1)).toThrow(
      /no speech to keep/,
    );
  });
});

describe("labelSpeech", () => {
  it("keeps the transcribed spelling and marks filler", () => {
    const tokens = labelSpeech({
      words: [
        { text: "So,", start: 0, end: 0.2 },
        { text: "um", start: 0.3, end: 0.5 },
        { text: "you", start: 0.6, end: 0.7 },
        { text: "know", start: 0.7, end: 0.9 },
        { text: "Mumbai.", start: 1, end: 1.4 },
      ],
    });
    expect(tokens.map((token) => [token.text, token.filler])).toEqual([
      ["So,", false],
      ["um", true],
      ["you", true],
      ["know", true],
      ["Mumbai.", false],
    ]);
  });
});
