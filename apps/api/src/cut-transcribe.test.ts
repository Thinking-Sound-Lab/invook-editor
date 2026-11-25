// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { transcriptFromJson, transcribeFromEnv, transcribeWithBinary } from "./cut-transcribe.js";

describe("cut transcription", () => {
  it("stays unset when no binary and no key are configured", () => {
    expect(transcribeFromEnv({})).toBeNull();
    expect(transcribeFromEnv({ INVOOK_TRANSCRIBE_API_KEY: "  " })).toBeNull();
  });

  it("reads word times from a transcription program before any API", async () => {
    const transcribe = transcribeFromEnv(
      { INVOOK_TRANSCRIBE_BIN: "whisper-local", INVOOK_TRANSCRIBE_API_KEY: "not-used" },
      {
        extractWav: async () => new Uint8Array([1, 2, 3]),
        spawn: async () => ({
          code: 0,
          stdout: JSON.stringify({
            words: [{ word: "hello", start: 0.2, end: 0.6 }],
          }),
          stderr: "",
        }),
        fetch: async () => {
          throw new Error("the API must not be called when a binary is set");
        },
      },
    );
    await expect(
      transcribe?.({ bytes: new Uint8Array([9]), contentType: "video/mp4" }),
    ).resolves.toEqual({
      words: [{ text: "hello", start: 0.2, end: 0.6 }],
    });
  });

  it("reads whisper.cpp offsets in milliseconds", () => {
    expect(
      transcriptFromJson({
        transcription: [{ text: "there", offsets: { from: 1200, to: 1600 } }],
      }),
    ).toEqual({ words: [{ text: "there", start: 1.2, end: 1.6 }] });
  });

  it("fails when the program prints no words", async () => {
    await expect(
      transcribeWithBinary(new Uint8Array([1]), {
        binary: "whisper-local",
        spawn: async () => ({ code: 0, stdout: "{}", stderr: "" }),
      }),
    ).rejects.toThrow(/no words/);
  });
});
