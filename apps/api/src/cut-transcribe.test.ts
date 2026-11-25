// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  WHISPER_REQUEST_BYTES,
  transcriptFromJson,
  transcribeFromEnv,
  transcribeWithBinary,
  transcribeWithModel,
} from "./cut-transcribe.js";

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

  it("names the 25 MB limit before calling the transcription API", async () => {
    let called = false;
    await expect(
      transcribeWithModel(new Uint8Array(WHISPER_REQUEST_BYTES + 1), {
        apiKey: "test-key",
        baseUrl: "https://example.invalid/v1",
        model: "whisper-1",
        fetch: () => {
          called = true;
          return Promise.reject(new Error("the API must not be called"));
        },
      }),
    ).rejects.toThrow(/25 MB transcription limit/);
    expect(called).toBe(false);
  });

  it("names a timeout when the transcription model does not answer in time", async () => {
    await expect(
      transcribeWithModel(new Uint8Array([1, 2, 3]), {
        apiKey: "test-key",
        baseUrl: "https://example.invalid/v1",
        model: "whisper-1",
        timeoutMs: 20,
        fetch: (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
            });
          }),
      }),
    ).rejects.toThrow(/transcription model took too long/);
  });

  it("stops a transcription program that writes too much or takes too long", async () => {
    const directory = await mkdtemp(join(tmpdir(), "invook-transcribe-limit-"));
    try {
      const flood = join(directory, "flood.sh");
      await writeFile(
        flood,
        "#!/bin/sh\nwhile true; do printf '%s' xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx; done\n",
      );
      await chmod(flood, 0o755);
      const transcribe = transcribeFromEnv(
        { INVOOK_TRANSCRIBE_BIN: flood },
        { extractWav: async () => new Uint8Array([1]), maxStdoutBytes: 1000, timeoutMs: 5000 },
      );
      await expect(
        transcribe?.({ bytes: new Uint8Array([1]), contentType: "video/mp4" }),
      ).rejects.toThrow(/too much output/);

      const slow = join(directory, "slow.sh");
      await writeFile(slow, "#!/bin/sh\nexec sleep 30\n");
      await chmod(slow, 0o755);
      const waiting = transcribeFromEnv(
        { INVOOK_TRANSCRIBE_BIN: slow },
        { extractWav: async () => new Uint8Array([1]), timeoutMs: 200 },
      );
      await expect(
        waiting?.({ bytes: new Uint8Array([1]), contentType: "video/mp4" }),
      ).rejects.toThrow(/took too long/);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
