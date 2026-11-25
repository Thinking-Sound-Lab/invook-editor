// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { firstDraftDrops } from "./cut-words.js";

describe("first draft from word times", () => {
  it("drops silence, um, you know, and the air between the kept words", () => {
    const drops = firstDraftDrops(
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
    expect(drops).toEqual([
      { start: 4.06, end: 5 },
      { start: 1.46, end: 3.54 },
      { start: 0, end: 0.94 },
    ]);
  });

  it("keeps like when it sits inside a tight phrase", () => {
    const drops = firstDraftDrops(
      {
        words: [
          { text: "I", start: 0.2, end: 0.4 },
          { text: "like", start: 0.45, end: 0.7 },
          { text: "this", start: 0.75, end: 1.1 },
        ],
      },
      1.5,
    );
    expect(drops).toEqual([
      { start: 1.16, end: 1.5 },
      { start: 0, end: 0.14 },
    ]);
  });

  it("drops like when a pause sets it apart from the words around it", () => {
    const drops = firstDraftDrops(
      {
        words: [
          { text: "like", start: 0.2, end: 0.5 },
          { text: "go", start: 1.2, end: 1.6 },
        ],
      },
      2,
    );
    expect(drops).toEqual([
      { start: 1.66, end: 2 },
      { start: 0, end: 1.14 },
    ]);
  });

  it("refuses a transcript that is only filler", () => {
    expect(() => firstDraftDrops({ words: [{ text: "um", start: 0.2, end: 0.5 }] }, 1)).toThrow(
      /no speech to keep/,
    );
  });
});
