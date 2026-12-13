// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FfmpegRunner } from "./runner.js";

/** Picture and sound measured by ffmpeg. */
export type MediaInfo = {
  durationSeconds: number;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  fps: number | null;
  videoCodec?: string;
};

/** Measure a video held in memory, such as an upload read from storage. */
export async function readMediaInfo(runner: FfmpegRunner, bytes: Uint8Array): Promise<MediaInfo> {
  const directory = await mkdtemp(join(tmpdir(), "invook-probe-"));
  try {
    const source = join(directory, "source.mp4");
    await writeFile(source, bytes);
    const result = await runner.exec(["-hide_banner", "-i", source]);
    const info = parseProbe(result.stderr);
    if (!info) {
      throw new Error("ffmpeg could not read that video.");
    }
    return info;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function parseProbe(stderr: string): MediaInfo | null {
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr);
  if (!duration) {
    return null;
  }
  const hours = Number(duration[1]);
  const minutes = Number(duration[2]);
  const secs = Number(duration[3]);
  const size = /Video:.*?(\d{2,5})x(\d{2,5})/.exec(stderr);
  const codec = /Video: (\w+)/.exec(stderr)?.[1];
  const fps = /(\d+(?:\.\d+)?) fps/.exec(stderr);
  // Phones store portrait video as landscape pixels plus a rotation. ffmpeg
  // turns the frames upright when it decodes, so report the upright size.
  const rotation = /displaymatrix: rotation of (-?\d+(?:\.\d+)?) degrees|rotate\s*:\s*(-?\d+)/.exec(
    stderr,
  );
  const quarterTurns = rotation ? Math.round(Number(rotation[1] ?? rotation[2]) / 90) : 0;
  const sideways = Math.abs(quarterTurns) % 2 === 1;
  const width = size ? Number(size[sideways ? 2 : 1]) : null;
  const height = size ? Number(size[sideways ? 1 : 2]) : null;
  return {
    ...(codec ? { videoCodec: codec } : {}),
    durationSeconds: hours * 3600 + minutes * 60 + secs,
    width,
    height,
    hasAudio: /Audio:/.test(stderr),
    fps: fps ? Number(fps[1]) : null,
  };
}
