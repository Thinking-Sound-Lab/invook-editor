// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import {
  acceptStory,
  speechServiceFromEnv,
  storyPrompt,
  storyReaderFromEnv,
  type StoryWord,
} from "./index.js";

// This package has no DOM dependency. Vitest runs with Node's Fetch API.
declare const Response: { json(body: unknown): unknown };

describe("@invook/ai-models", () => {
  it("chooses Deepgram for speech when its key is set, else OpenAI whisper", () => {
    expect(speechServiceFromEnv({ DEEPGRAM_API_KEY: "d", OPENAI_API_KEY: "o" })?.name).toBe(
      "deepgram",
    );
    expect(speechServiceFromEnv({ OPENAI_API_KEY: "o" })?.name).toBe("openai");
    expect(speechServiceFromEnv({})).toBeNull();
  });

  it("retains Deepgram sentence endings on the timed words", async () => {
    const alternative = {
      transcript: "Ready?",
      words: [{ word: "ready", punctuated_word: "Ready?", start: 0.1, end: 0.5 }],
    };
    vi.stubGlobal("fetch", async () =>
      Response.json({ results: { channels: [{ alternatives: [alternative] }] } }),
    );
    try {
      const service = speechServiceFromEnv({ DEEPGRAM_API_KEY: "test" })!;
      const result = await service.transcribe(
        new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69]),
      );
      expect(result.words).toEqual([{ text: "Ready?", start: 0.1, end: 0.5 }]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("ignores a key that is only whitespace", () => {
    expect(speechServiceFromEnv({ DEEPGRAM_API_KEY: "  ", OPENAI_API_KEY: "o" })?.name).toBe(
      "openai",
    );
  });

  it("reads the story with Claude when its key is set, else GPT, else not at all", () => {
    expect(storyReaderFromEnv({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" })?.model).toBe(
      "anthropic:claude-sonnet-5-5",
    );
    expect(storyReaderFromEnv({ OPENAI_API_KEY: "o" })?.model).toBe("openai:gpt-6.2-sol");
    expect(storyReaderFromEnv({ DEEPGRAM_API_KEY: "d" })).toBeNull();
    expect(
      storyReaderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "openai:gpt-6-luna" })?.model,
    ).toBe("openai:gpt-6-luna");
    expect(storyReaderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "off" })).toBeNull();
    // A named model whose provider has no key is not used.
    expect(
      storyReaderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "anthropic:claude-haiku-5-5" }),
    ).toBeNull();
  });

  it("writes each recording as indexed words, a line per phrase, filler in braces", () => {
    const words: StoryWord[] = [
      { text: "So", start: 0.5, end: 0.7, filler: false },
      { text: "um", start: 0.8, end: 1.0, filler: true },
      { text: "today.", start: 1.1, end: 1.5, filler: false },
      { text: "So", start: 1.6, end: 1.8, filler: false },
      { text: "today", start: 2.6, end: 3.0, filler: false },
    ];
    expect(
      storyPrompt([
        { id: "s1", words },
        { id: "s2", words: [] },
      ]),
    ).toBe(
      "Recording s1:\n0.5s 0:So 1:{um} 2:today.\n1.6s 3:So\n2.6s 4:today\n\nRecording s2:\n(no speech)",
    );
  });

  it("keeps sensible cuts and order, merges neighbours, and drops what points nowhere", () => {
    const story = acceptStory(
      {
        summary: " How to brew coffee. ",
        changes: "Moved the hook to the start.",
        cuts: [
          { recording: "s1", from: 3, to: 2, kind: "retake", note: "reversed" },
          { recording: "s1", from: 4, to: 4, kind: "stumble", note: "touching" },
          { recording: "s1", from: 8, to: 99, kind: "aside", note: "past the end" },
          { recording: "s7", from: 0, to: 1, kind: "retake", note: "no such recording" },
        ],
        order: [
          { recording: "s1", start: 5 },
          { recording: "s1", start: 0 },
          { recording: "s1", start: 40 },
          { recording: "s9", start: 0 },
        ],
      },
      [{ id: "s1", words: words(10) }],
    );
    expect(story).toEqual({
      summary: "How to brew coffee.",
      changes: "Moved the hook to the start.",
      cuts: {
        s1: [
          { from: 2, to: 4, note: "reversed" },
          { from: 8, to: 9, note: "past the end" },
        ],
      },
      order: [
        { sourceId: "s1", word: 5 },
        { sourceId: "s1", word: 0 },
      ],
    });
  });

  it("lets a second take replace the first, but never cut more than one take's worth", () => {
    const takes = [
      { id: "s1", words: words(10) },
      { id: "s2", words: words(10) },
    ];
    const cut = (recording: string, from: number, to: number) => ({
      recording,
      from,
      to,
      kind: "retake" as const,
      note: "better take",
    });
    const base = { summary: "", changes: "", order: [] };
    expect(acceptStory({ ...base, cuts: [cut("s1", 0, 9)] }, takes).cuts["s1"]).toHaveLength(1);
    expect(() => acceptStory({ ...base, cuts: [cut("s1", 0, 9), cut("s2", 0, 6)] }, takes)).toThrow(
      "most of the speech",
    );
    expect(() =>
      acceptStory({ ...base, cuts: [cut("s1", 0, 6)] }, [{ id: "s1", words: words(10) }]),
    ).toThrow("most of the speech");
  });

  it("refuses to drop takes whose words are said nowhere else", () => {
    // Five takes, each a different part of a tutorial: four are not retakes of the fifth.
    const parts = Array.from({ length: 5 }, (_, part) => ({
      id: `s${part + 1}`,
      words: words(100).map((word) => ({ ...word, text: `p${part}w${word.text}` })),
    }));
    const dropped = (recording: string) => ({
      recording,
      from: 0,
      to: 99,
      kind: "retake" as const,
      note: "said again",
    });
    expect(() =>
      acceptStory(
        {
          summary: "",
          changes: "",
          order: [],
          cuts: ["s1", "s2", "s3", "s4"].map(dropped),
        },
        parts,
      ),
    ).toThrow("not said again anywhere");
  });

  it("puts the model's summary on one line", () => {
    const story = acceptStory(
      {
        summary: "Brew better coffee.\n\nNo new gear.",
        changes: "Kept\nthe order.",
        cuts: [],
        order: [],
      },
      [{ id: "s1", words: words(10) }],
    );
    expect(story.summary).toBe("Brew better coffee. No new gear.");
    expect(story.changes).toBe("Kept the order.");
  });
});

function words(count: number): StoryWord[] {
  return Array.from({ length: count }, (_, index) => ({
    text: `w${index}`,
    start: index,
    end: index + 0.5,
    filler: false,
  }));
}
