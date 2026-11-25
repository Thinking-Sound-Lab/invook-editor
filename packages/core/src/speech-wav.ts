// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { InvookError } from "./errors.js";

const EXTRACT_TIMEOUT_MS = 3 * 60 * 1000;

/** 16 kHz mono wav for a transcription program. The video bytes are not sent anywhere. */
export async function extractSpeechWav(
  bytes: Uint8Array,
  timeoutMs = EXTRACT_TIMEOUT_MS,
): Promise<Uint8Array> {
  const runner = createProcessFfmpegRunner();
  const directory = await mkdtemp(join(tmpdir(), "invook-speech-"));
  try {
    const source = join(directory, "source");
    const wav = join(directory, "speech.wav");
    await writeFile(source, bytes);
    const running = runner.run([
      "-y",
      "-hide_banner",
      "-i",
      source,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      "-f",
      "wav",
      wav,
    ]);
    running.stdin.end();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      running.kill();
    }, timeoutMs);
    const result = await running.done;
    clearTimeout(timer);
    if (timedOut) {
      throw new InvookError("E_VALIDATION", "Reading the audio took too long.");
    }
    if (result.code !== 0) {
      throw new InvookError("E_VALIDATION", "ffmpeg could not read the audio.");
    }
    return new Uint8Array(await readFile(wav));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
