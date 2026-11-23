// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readImageArchive, storedName } from "../frames/archive.js";
import type { FfmpegRunner } from "./runner.js";
import {
  audioExtractArguments,
  proxyPictureHeight,
  sequenceProxyArguments,
  videoProxyArguments,
} from "./proxy.js";

export type IngestArtifact = {
  role: "proxy" | "audio" | "frame";
  name: string;
  contentType: string;
  bytes: Uint8Array;
};

export async function buildIngestArtifacts(
  runner: FfmpegRunner,
  input: {
    bytes: Uint8Array;
    kind: "video" | "audio" | "image" | "sequence" | "font";
    sequenceFps: number | null;
    hasAudio: boolean;
    hasAlpha: boolean;
    height: number | null;
  },
): Promise<IngestArtifact[]> {
  if (input.kind === "sequence" && input.sequenceFps) return sequenceArtifacts(runner, input);
  if (input.kind === "video" && input.height) return videoArtifacts(runner, input);
  if (input.kind === "audio") return audioOnly(runner, input.bytes);
  return [];
}

async function sequenceArtifacts(
  runner: FfmpegRunner,
  input: {
    bytes: Uint8Array;
    sequenceFps: number | null;
    hasAlpha: boolean;
    height: number | null;
  },
): Promise<IngestArtifact[]> {
  const archive = readImageArchive(input.bytes);
  if (archive.error || archive.frames.length === 0) return [];
  const frames = archive.frames.filter((frame) => frame.bytes.byteLength > 0 && frame.png);
  if (frames.length === 0) return [];
  const directory = await mkdtemp(join(tmpdir(), "invook-seq-"));
  try {
    for (const frame of frames) {
      await writeFile(join(directory, storedName(frame.index)), frame.bytes);
    }
    const output = join(directory, "proxy.mp4");
    const height = proxyPictureHeight(archive.height ?? input.height ?? 2);
    const result = await runner.exec(
      sequenceProxyArguments({
        pattern: join(directory, "%06d.png"),
        outputPath: output,
        fps: input.sequenceFps ?? 24,
        pictureHeight: height,
        stackedAlpha: archive.hasAlpha,
      }),
    );
    if (result.code !== 0) throw new Error(result.stderr.slice(-1500));
    const proxy = await readFile(output);
    return [
      { role: "proxy", name: "proxy.mp4", contentType: "video/mp4", bytes: proxy },
      ...frames.map((frame) => ({
        role: "frame" as const,
        name: storedName(frame.index),
        contentType: "image/png",
        bytes: frame.bytes,
      })),
    ];
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function videoArtifacts(
  runner: FfmpegRunner,
  input: { bytes: Uint8Array; hasAudio: boolean; hasAlpha: boolean; height: number | null },
): Promise<IngestArtifact[]> {
  const directory = await mkdtemp(join(tmpdir(), "invook-proxy-"));
  try {
    const source = join(directory, "source");
    const output = join(directory, "proxy.mp4");
    await writeFile(source, input.bytes);
    const probed = await runner.exec(["-hide_banner", "-i", source]);
    const rate = Number(/(\d+(?:\.\d+)?) fps/.exec(probed.stderr)?.[1] ?? "24");
    const fps = rate >= 50 ? 60 : rate >= 27 ? 30 : rate >= 24.5 ? 25 : 24;
    const result = await runner.exec(
      videoProxyArguments({
        inputPath: source,
        outputPath: output,
        fps,
        pictureHeight: proxyPictureHeight(input.height ?? 2),
        stackedAlpha: input.hasAlpha,
      }),
    );
    if (result.code !== 0) throw new Error(result.stderr.slice(-1500));
    const artifacts: IngestArtifact[] = [
      { role: "proxy", name: "proxy.mp4", contentType: "video/mp4", bytes: await readFile(output) },
    ];
    if (input.hasAudio) {
      const audioPath = join(directory, "audio.m4a");
      const audio = await runner.exec(audioExtractArguments(source, audioPath));
      if (audio.code === 0) {
        artifacts.push({
          role: "audio",
          name: "audio.m4a",
          contentType: "audio/mp4",
          bytes: await readFile(audioPath),
        });
      }
    }
    return artifacts;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function audioOnly(runner: FfmpegRunner, bytes: Uint8Array): Promise<IngestArtifact[]> {
  const directory = await mkdtemp(join(tmpdir(), "invook-audio-"));
  try {
    const source = join(directory, "source");
    const output = join(directory, "audio.m4a");
    await writeFile(source, bytes);
    const result = await runner.exec(audioExtractArguments(source, output));
    if (result.code !== 0) return [];
    return [
      { role: "audio", name: "audio.m4a", contentType: "audio/mp4", bytes: await readFile(output) },
    ];
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
