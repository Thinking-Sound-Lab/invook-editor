// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProcessFfmpegRunner } from "@invook/renderer";
import { InvookError } from "./errors.js";

/** 16 kHz mono wav for a transcription program. The video bytes are not sent anywhere. */
export async function extractSpeechWav(bytes: Uint8Array): Promise<Uint8Array> {
  const runner = createProcessFfmpegRunner();
  const directory = await mkdtemp(join(tmpdir(), "invook-speech-"));
  try {
    const source = join(directory, "source");
    const wav = join(directory, "speech.wav");
    await writeFile(source, bytes);
    const result = await runner.exec([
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
    if (result.code !== 0) {
      throw new InvookError("E_VALIDATION", "ffmpeg could not read the audio.");
    }
    return new Uint8Array(await readFile(wav));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
