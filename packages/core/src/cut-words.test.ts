// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { draftSummary, planFirstDraft } from "./cut-words.js";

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
      { start: 0.94, end: 1.46 },
      { start: 3.54, end: 4.06 },
    ]);
    expect(draftSummary(draft)).toBe("First draft. Dropped silence, filler words, and air gaps.");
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
    expect(draft.spans).toEqual([{ start: 0.14, end: 1.16 }]);
    expect(draft.fillers).toBe(false);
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
    expect(leading.spans).toEqual([{ start: 0.14, end: 0.96 }]);
    expect(leading.fillers).toBe(false);

    const trailing = planFirstDraft(
      {
        words: [
          { text: "I", start: 0.2, end: 0.4 },
          { text: "like", start: 0.45, end: 0.7 },
        ],
      },
      1,
    );
    expect(trailing.spans).toEqual([{ start: 0.14, end: 0.76 }]);
    expect(trailing.fillers).toBe(false);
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
      { start: 0.04, end: 0.46 },
      { start: 1.94, end: 2.36 },
    ]);
    expect(draft.fillers).toBe(true);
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
      { start: 0.14, end: 0.56 },
      { start: 1.94, end: 2.46 },
    ]);
    expect(draft.fillers).toBe(false);
    expect(draft.airGaps).toBe(true);
  });

  it("keeps the content word when one token mixes a filler with speech", () => {
    const draft = planFirstDraft({ words: [{ text: "um hello", start: 0.2, end: 1.2 }] }, 1.5);
    expect(draft.spans).toEqual([{ start: 0.7, end: 1.26 }]);
    expect(draft.fillers).toBe(true);
  });

  it("keeps a non-Latin transcript as speech", () => {
    const draft = planFirstDraft({ words: [{ text: "नमस्ते", start: 0.4, end: 1.0 }] }, 1.5);
    expect(draft.spans).toEqual([{ start: 0.34, end: 1.06 }]);
    expect(draft.fillers).toBe(false);
  });

  it("names a trailing silence without claiming fillers or air gaps", () => {
    const draft = planFirstDraft({ words: [{ text: "hello", start: 0, end: 0.5 }] }, 2);
    expect(draftSummary(draft)).toBe("First draft. Dropped the trailing silence.");
  });

  it("refuses a transcript that is only filler", () => {
    expect(() => planFirstDraft({ words: [{ text: "um", start: 0.2, end: 0.5 }] }, 1)).toThrow(
      /no speech to keep/,
    );
  });
});
