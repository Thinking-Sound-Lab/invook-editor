// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { describe, expect, it } from "vitest";
import {
  extractSpeechWav,
  transcriptFromJson,
  transcribeFromEnv,
  transcribeWithModel,
} from "./cut-transcribe.js";

const spoken = {
  words: [
    { word: "we", start: 1, end: 1.2 },
    { word: "will", start: 1.2, end: 1.45 },
    { word: "circle", start: 1.45, end: 1.9 },
    { word: "back", start: 1.9, end: 2.2 },
  ],
};

describe("cut transcription", () => {
  it("does not call the network or a binary when no transcription key is set", () => {
    let called = false;
    const fetchImpl: typeof fetch = () => {
      called = true;
      return Promise.reject(new Error("network"));
    };
    expect(transcribeFromEnv({}, { fetch: fetchImpl })).toBeNull();
    expect(
      transcribeFromEnv(
        { INVOOK_MODEL_API_KEY: "edit-key", INVOOK_TRANSCRIBE_BASE_URL: "https://example.test/v1" },
        { fetch: fetchImpl },
      ),
    ).toBeNull();
    expect(called).toBe(false);
  });

  it("reads word times from the transcription model", async () => {
    const transcribe = transcribeFromEnv(
      {
        INVOOK_TRANSCRIBE_API_KEY: "test-key",
        INVOOK_TRANSCRIBE_BASE_URL: "https://example.test/v1",
      },
      {
        extractWav: async (bytes) => bytes,
        fetch: async (input, init) => {
          expect(String(input)).toBe("https://example.test/v1/audio/transcriptions");
          expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-key");
          expect(init?.body).toBeInstanceOf(FormData);
          const form = init?.body as FormData;
          expect(form.get("model")).toBe("whisper-1");
          expect(form.get("response_format")).toBe("verbose_json");
          return Response.json(spoken);
        },
      },
    );
    await expect(
      transcribe?.({ bytes: new Uint8Array([1, 2, 3]), contentType: "video/mp4" }),
    ).resolves.toEqual({
      words: [
        { text: "we", start: 1, end: 1.2 },
        { text: "will", start: 1.2, end: 1.45 },
        { text: "circle", start: 1.45, end: 1.9 },
        { text: "back", start: 1.9, end: 2.2 },
      ],
    });
  });

  it("keeps the API key out of a failed transcription error", async () => {
    await expect(
      transcribeWithModel(new Uint8Array([1]), {
        apiKey: "secret-key",
        baseUrl: "https://example.test/v1",
        model: "whisper-1",
        fetch: async () => new Response("secret-key", { status: 502 }),
      }),
    ).rejects.toThrow(/^The transcription model did not answer\.$/);
  });

  it("reads a fixture from the transcription binary and does not call the network", async () => {
    let fetched = false;
    const transcribe = transcribeFromEnv(
      { INVOOK_TRANSCRIBE_BIN: "whisper-stub", INVOOK_TRANSCRIBE_API_KEY: "test-key" },
      {
        extractWav: async (bytes) => bytes,
        fetch: async () => {
          fetched = true;
          return Promise.reject(new Error("network"));
        },
        spawn: async (binary, args) => {
          expect(binary).toBe("whisper-stub");
          expect(args[0]).toMatch(/speech\.wav$/);
          return {
            code: 0,
            stdout: JSON.stringify(spoken),
            stderr: "",
          };
        },
      },
    );
    const transcript = await transcribe?.({
      bytes: new Uint8Array([9]),
      contentType: "video/mp4",
    });
    expect(fetched).toBe(false);
    expect(transcript?.words[0]?.text).toBe("we");
    expect(transcript?.words[3]?.end).toBe(2.2);
  });

  it("reads word times from whisper-style JSON", () => {
    expect(
      transcriptFromJson({
        segments: [{ words: [{ word: "circle", start: 1.45, end: 1.9 }] }],
      }).words,
    ).toEqual([{ text: "circle", start: 1.45, end: 1.9 }]);
    expect(
      transcriptFromJson({
        transcription: [
          { text: " we", offsets: { from: 1000, to: 1200 } },
          { text: " back", offsets: { from: 1900, to: 2200 } },
        ],
      }).words,
    ).toEqual([
      { text: "we", start: 1, end: 1.2 },
      { text: "back", start: 1.9, end: 2.2 },
    ]);
    expect(() => transcriptFromJson({ words: [] })).toThrow(/no words/);
  });

  it("extracts a wav with ffmpeg", async () => {
    const wav = await extractSpeechWav(await colorClip(0.4));
    expect(Buffer.from(wav.subarray(0, 4)).toString("utf8")).toBe("RIFF");
  });
});

async function colorClip(duration: number): Promise<Uint8Array> {
  const runner = createProcessFfmpegRunner();
  const directory = await mkdtemp(join(tmpdir(), "invook-wav-src-"));
  try {
    const output = join(directory, "clip.mp4");
    const result = await runner.exec([
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=blue:s=160x90:d=${duration}:r=30`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${duration}`,
      "-shortest",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-400));
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
