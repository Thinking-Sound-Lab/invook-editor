// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { labelSpeech, planFirstDraft, quietSpans, widenRetakes } from "./cut-words.js";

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

describe("paced speech", () => {
  it("retains a longer breath after a sentence and checks the actual audio", () => {
    const transcript = {
      words: [
        { text: "Hello.", start: 0.1, end: 0.7 },
        { text: "World", start: 1.5, end: 1.9 },
      ],
    };
    expect(
      planFirstDraft(transcript, 2, { pacing: "balanced", quiet: [{ start: 0.76, end: 1.45 }] })
        .spans,
    ).toEqual([
      { start: 0.04, end: 0.92 },
      { start: 1.39, end: 2 },
    ]);
    expect(planFirstDraft(transcript, 2, { pacing: "balanced", quiet: [] }).spans).toHaveLength(1);
  });
  it("does not split short intraphrase gaps, or drop a soft whole word", () => {
    const transcript = {
      words: [
        { text: "very", start: 0, end: 0.27 },
        { text: "very", start: 0.51, end: 0.9 },
        { text: "important", start: 0.92, end: 1.6 },
      ],
    };
    expect(
      planFirstDraft(transcript, 2, { pacing: "natural", quiet: [{ start: 0.3, end: 0.91 }] })
        .spans,
    ).toEqual([{ start: 0, end: 1.74 }]);
    expect(planFirstDraft(transcript, 2, { pacing: "tight" }).spans).toHaveLength(2);
  });
  it("measures pauses against steady background noise without erasing continuous speech", () => {
    const noisy = Uint8Array.from([
      ...Array(50).fill(100),
      ...Array(25).fill(13),
      ...Array(50).fill(90),
    ]);
    expect(quietSpans(noisy, 50)).toEqual([{ start: 1, end: 1.5 }]);
    expect(quietSpans(new Uint8Array(100).fill(30), 50)).toEqual([]);
  });
  it("retains meaningful expressions and combining marks", () => {
    for (const line of [
      "I mean what I say",
      "Do you know me",
      "what kind of car",
      "I like this",
      "नमस्ते friends कैसे हो",
    ]) {
      const words = line
        .split(" ")
        .map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));
      expect(
        labelSpeech({ words })
          .filter((w) => !w.filler)
          .map((w) => w.text),
      ).toEqual(line.split(" "));
    }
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

  it("cuts the silence the sound shows, even inside a word timed over a pause", () => {
    // The speech service timed "and" over 1.2 s; the sound says 0.9 s of it is silence.
    const transcript = {
      words: [
        { text: "blender", start: 1.0, end: 1.5 },
        { text: "and", start: 1.5, end: 2.7 },
        { text: "cloud", start: 2.7, end: 3.1 },
      ],
    };
    const quiet = [{ start: 1.7, end: 2.6 }];
    expect(planFirstDraft(transcript, 4).spans).toEqual([{ start: 0.98, end: 3.14 }]);
    // Air stays either side of the speech: 80 ms after it fades, 40 ms before it starts.
    expect(planFirstDraft(transcript, 4, { quiet }).spans).toEqual([
      { start: 0.98, end: 1.78 },
      { start: 2.56, end: 3.14 },
    ]);
    // A kept piece that is only silence goes; short silence stays.
    expect(
      planFirstDraft({ words: [{ text: "and", start: 5, end: 5.8 }, ...transcript.words] }, 6, {
        quiet: [
          { start: 4.9, end: 5.9 },
          { start: 1.6, end: 1.75 },
        ],
      }).spans,
    ).toEqual([{ start: 0.98, end: 3.14 }]);
  });

  it("finds silence from the sound level, against the recording's own speech", () => {
    // 50 levels a second: speech at 60, a 0.3 s pause at 3, a 0.1 s dip, then speech.
    const levels = Uint8Array.from([
      ...Array<number>(50).fill(60),
      ...Array<number>(15).fill(3),
      ...Array<number>(50).fill(60),
      ...Array<number>(5).fill(2),
      ...Array<number>(50).fill(60),
    ]);
    expect(quietSpans(levels, 50)).toEqual([{ start: 1, end: 1.3 }]);
    // The same recording ten times quieter: the same pause, not all of it.
    expect(
      quietSpans(
        levels.map((level) => Math.round(level / 10)),
        50,
      ),
    ).toEqual([]);
    expect(
      quietSpans(
        Uint8Array.from([...Array(50).fill(30), ...Array(15).fill(2), ...Array(50).fill(30)]),
        50,
      ),
    ).toEqual([{ start: 1, end: 1.3 }]);
  });

  it("widens a retake cut over words said again on both sides of it", () => {
    // "this report where, where you can rent blender, where you can rent gpus":
    // the model cut the middle attempt but left the first "where".
    const transcript = {
      words: [
        "this",
        "report",
        "where",
        "where",
        "you",
        "can",
        "rent",
        "blender",
        "where",
        "you",
        "can",
        "rent",
        "gpus",
      ].map((text, index) => ({ text, start: index * 0.5, end: index * 0.5 + 0.4 })),
    };
    const cut = { from: 3, to: 7, note: "said again" };
    const widened = widenRetakes(transcript, [cut]);
    expect(widened).toEqual([cut, { from: 2, to: 2, note: "said again after the cut" }]);
    expect(
      labelSpeech(transcript, widened)
        .filter((token) => !token.retake)
        .map((token) => token.text)
        .join(" "),
    ).toBe("this report where you can rent gpus");
    // Nothing repeats across the cut: it stays as it was.
    expect(widenRetakes(transcript, [{ from: 8, to: 11, note: "" }])).toHaveLength(1);
  });

  it("keeps a word that a dropped word was timed over", () => {
    // A stammered "with" timed from 0.5 to 2.6 s runs over the "with blender" kept after it.
    const draft = planFirstDraft(
      {
        words: [
          { text: "for", start: 0, end: 0.4 },
          { text: "with", start: 0.5, end: 2.6 },
          { text: "with", start: 2.4, end: 2.6 },
          { text: "blender", start: 2.6, end: 3.0 },
        ],
      },
      4,
      { retakes: [{ from: 1, to: 1, note: "stammer" }] },
    );
    expect(draft.spans).toEqual([
      { start: 0, end: 0.44 },
      // Up to where the stammer now ends: the air before a word never reaches into a dropped one.
      { start: 2.4, end: 3.04 },
    ]);
  });
});
