// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { audibleSources, ffmpegAudioGraph, planAudio } from "@invook/audio-plan";
import type { RenderGraph } from "@invook/timeline";
import type { FfmpegRunner } from "../ffmpeg/runner.js";
import type { ServedFile } from "../server/loopback.js";

/** Mix the audio plan to one AAC file. Returns false when the timeline is silent. */
export async function mixGraphAudio(
  runner: FfmpegRunner,
  graph: RenderGraph,
  files: Map<string, ServedFile>,
  outputPath: string,
): Promise<boolean> {
  const plan = planAudio(graph);
  const sources = audibleSources(plan);
  const filter = ffmpegAudioGraph(plan);
  if (!filter || sources.length === 0) return false;
  const directory = await mkdtemp(join(tmpdir(), "invook-mix-"));
  try {
    const inputs: string[] = [];
    for (const [index, source] of sources.entries()) {
      const path = new URL(source.url).pathname;
      const file = files.get(path) ?? files.get(decodeURIComponent(path));
      if (!file) throw new Error(`Audio for ${source.id} is not available to the mix.`);
      const input = join(directory, `source-${index}`);
      await writeFile(input, file.body);
      inputs.push("-i", input);
    }
    const result = await runner.exec([
      "-y",
      ...inputs,
      "-filter_complex",
      filter.filter,
      "-map",
      filter.output,
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      outputPath,
    ]);
    if (result.code !== 0) {
      throw new Error(`Audio mix failed: ${result.stderr.slice(-2000)}`);
    }
    return true;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export async function muxAudio(
  runner: FfmpegRunner,
  videoPath: string,
  audioPath: string,
  outputPath: string,
): Promise<void> {
  const result = await runner.exec([
    "-y",
    "-i",
    videoPath,
    "-i",
    audioPath,
    "-c:v",
    "copy",
    "-c:a",
    "copy",
    "-movflags",
    "+faststart",
    outputPath,
  ]);
  if (result.code !== 0) throw new Error(`Mux failed: ${result.stderr.slice(-2000)}`);
}
