// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  acceptRetakes,
  retakeFinderFromEnv,
  retakePrompt,
  speechServiceFromEnv,
  type RetakeWord,
} from "./index.js";

describe("@invook/ai-models", () => {
  it("chooses Deepgram for speech when its key is set, else OpenAI whisper", () => {
    expect(speechServiceFromEnv({ DEEPGRAM_API_KEY: "d", OPENAI_API_KEY: "o" })?.name).toBe(
      "deepgram",
    );
    expect(speechServiceFromEnv({ OPENAI_API_KEY: "o" })?.name).toBe("openai");
    expect(speechServiceFromEnv({})).toBeNull();
  });

  it("ignores a key that is only whitespace", () => {
    expect(speechServiceFromEnv({ DEEPGRAM_API_KEY: "  ", OPENAI_API_KEY: "o" })?.name).toBe(
      "openai",
    );
  });

  it("reads retakes with Claude when its key is set, else GPT, else not at all", () => {
    expect(retakeFinderFromEnv({ ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" })?.model).toBe(
      "anthropic:claude-sonnet-5-5",
    );
    expect(retakeFinderFromEnv({ OPENAI_API_KEY: "o" })?.model).toBe("openai:gpt-6.2-sol");
    expect(retakeFinderFromEnv({ DEEPGRAM_API_KEY: "d" })).toBeNull();
    expect(
      retakeFinderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "openai:gpt-6-luna" })?.model,
    ).toBe("openai:gpt-6-luna");
    expect(retakeFinderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "off" })).toBeNull();
    // A named model whose provider has no key is not used.
    expect(
      retakeFinderFromEnv({ OPENAI_API_KEY: "o", INVOOK_EDIT_MODEL: "anthropic:claude-haiku-5-5" }),
    ).toBeNull();
  });

  it("writes the transcript as indexed words, a line per phrase, filler in braces", () => {
    const words: RetakeWord[] = [
      { text: "So", start: 0.5, end: 0.7, filler: false },
      { text: "um", start: 0.8, end: 1.0, filler: true },
      { text: "today.", start: 1.1, end: 1.5, filler: false },
      { text: "So", start: 1.6, end: 1.8, filler: false },
      { text: "today", start: 2.6, end: 3.0, filler: false },
    ];
    expect(retakePrompt(words)).toBe(
      "Transcript:\n0.5s 0:So 1:{um} 2:today.\n1.6s 3:So\n2.6s 4:today",
    );
  });

  it("keeps sensible ranges, merges neighbours, and refuses to cut most of the speech", () => {
    const words: RetakeWord[] = Array.from({ length: 10 }, (_, index) => ({
      text: `w${index}`,
      start: index,
      end: index + 0.5,
      filler: false,
    }));
    expect(
      acceptRetakes(
        [
          { from: 3, to: 2, note: "reversed" },
          { from: 4, to: 4, note: "touching" },
          { from: 8, to: 99, note: "past the end" },
        ],
        words,
      ),
    ).toEqual([
      { from: 2, to: 4, note: "reversed" },
      { from: 8, to: 9, note: "past the end" },
    ]);
    expect(() => acceptRetakes([{ from: 0, to: 6, note: "too much" }], words)).toThrow(
      "most of the speech",
    );
  });
});
