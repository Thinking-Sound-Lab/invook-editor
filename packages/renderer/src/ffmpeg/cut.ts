// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FfmpegRunner } from "./runner.js";

/** Picture and sound measured by ffmpeg. A cut copies these, it does not draw frames. */
export type MediaInfo = {
  durationSeconds: number;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  fps: number | null;
};

export type CutMedia = MediaInfo & {
  bytes: Uint8Array;
};

export async function readMediaInfo(runner: FfmpegRunner, bytes: Uint8Array): Promise<MediaInfo> {
  return withSource(bytes, async (source) => probeFile(runner, source));
}

/** Keep `[start, end)` by re-encoding that span. Times are seconds. */
export async function trimMedia(
  runner: FfmpegRunner,
  input: { readonly bytes: Uint8Array; readonly start: number; readonly end: number },
): Promise<CutMedia> {
  return withSource(input.bytes, async (source, directory) => {
    const info = await probeFile(runner, source);
    const output = join(directory, "cut.mp4");
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-i",
      source,
      "-ss",
      seconds(input.start),
      "-t",
      seconds(input.end - input.start),
      ...encodeMaps(info.hasAudio),
      "-movflags",
      "+faststart",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(stderrTail(result.stderr));
    }
    return finish(runner, output);
  });
}

/**
 * Remove `[start, end)` and join the kept head and tail.
 * A side shorter than a frame is dropped instead of being concatenated.
 */
export async function dropSpanMedia(
  runner: FfmpegRunner,
  input: { readonly bytes: Uint8Array; readonly start: number; readonly end: number },
): Promise<CutMedia> {
  return withSource(input.bytes, async (source, directory) => {
    const info = await probeFile(runner, source);
    const head = input.start;
    const tailSeconds = Math.max(0, info.durationSeconds - input.end);
    if (head < FRAME_GAP && tailSeconds < FRAME_GAP) {
      throw new Error("That span covers the whole video, so there is nothing to keep.");
    }
    if (head < FRAME_GAP) {
      return trimMedia(runner, { bytes: input.bytes, start: input.end, end: info.durationSeconds });
    }
    if (tailSeconds < FRAME_GAP) {
      return trimMedia(runner, { bytes: input.bytes, start: 0, end: input.start });
    }
    const output = join(directory, "joined.mp4");
    const filter = joinFilter(input.start, input.end, info.hasAudio);
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-i",
      source,
      "-filter_complex",
      filter,
      "-map",
      "[v]",
      ...(info.hasAudio ? ["-map", "[a]", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(stderrTail(result.stderr));
    }
    return finish(runner, output);
  });
}

/**
 * Keep the spoken spans in one encode. One span is a trim. Several spans are one concat graph.
 */
export async function keepSpansMedia(
  runner: FfmpegRunner,
  input: {
    readonly bytes: Uint8Array;
    readonly spans: readonly { readonly start: number; readonly end: number }[];
  },
): Promise<CutMedia> {
  const spans = [...input.spans].sort((left, right) => left.start - right.start);
  const first = spans[0];
  if (!first) {
    throw new Error("There is no speech to keep.");
  }
  if (spans.length === 1) {
    return trimMedia(runner, { bytes: input.bytes, start: first.start, end: first.end });
  }
  return withSource(input.bytes, async (source, directory) => {
    const info = await probeFile(runner, source);
    const output = join(directory, "kept.mp4");
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-i",
      source,
      "-filter_complex",
      keepFilter(spans, info.hasAudio),
      "-map",
      "[v]",
      ...(info.hasAudio ? ["-map", "[a]", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(stderrTail(result.stderr));
    }
    return finish(runner, output);
  });
}

const FRAME_GAP = 0.05;

async function withSource<T>(
  bytes: Uint8Array,
  run: (source: string, directory: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), "invook-cut-"));
  try {
    const source = join(directory, "source.mp4");
    await writeFile(source, bytes);
    return await run(source, directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function finish(runner: FfmpegRunner, output: string): Promise<CutMedia> {
  const info = await probeFile(runner, output);
  const bytes = new Uint8Array(await readFile(output));
  return { ...info, bytes };
}

async function probeFile(runner: FfmpegRunner, path: string): Promise<MediaInfo> {
  const result = await runner.exec(["-hide_banner", "-i", path]);
  const info = parseProbe(result.stderr);
  if (!info) {
    throw new Error("ffmpeg could not read that video.");
  }
  return info;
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
  const fps = /(\d+(?:\.\d+)?) fps/.exec(stderr);
  return {
    durationSeconds: hours * 3600 + minutes * 60 + secs,
    width: size ? Number(size[1]) : null,
    height: size ? Number(size[2]) : null,
    hasAudio: /Audio:/.test(stderr),
    fps: fps ? Number(fps[1]) : null,
  };
}

function encodeMaps(hasAudio: boolean): string[] {
  return [
    "-map",
    "0:v:0",
    "-vf",
    "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "23",
    "-pix_fmt",
    "yuv420p",
    ...(hasAudio ? ["-map", "0:a:0", "-c:a", "aac", "-b:a", "128k"] : ["-an"]),
  ];
}

function keepFilter(
  spans: readonly { readonly start: number; readonly end: number }[],
  hasAudio: boolean,
): string {
  const picture = "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p";
  const video = spans.map(
    (span, index) =>
      `[0:v]trim=start=${seconds(span.start)}:end=${seconds(span.end)},setpts=PTS-STARTPTS,${picture}[v${index}]`,
  );
  if (!hasAudio) {
    const inputs = spans.map((_, index) => `[v${index}]`).join("");
    return `${video.join(";")};${inputs}concat=n=${spans.length}:v=1:a=0[v]`;
  }
  const audio = spans.map(
    (span, index) =>
      `[0:a]atrim=start=${seconds(span.start)}:end=${seconds(span.end)},asetpts=PTS-STARTPTS[a${index}]`,
  );
  const inputs = spans.map((_, index) => `[v${index}][a${index}]`).join("");
  return `${video.join(";")};${audio.join(";")};${inputs}concat=n=${spans.length}:v=1:a=1[v][a]`;
}

function joinFilter(start: number, end: number, hasAudio: boolean): string {
  const picture = "scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p";
  const video = [
    `[0:v]trim=start=0:end=${seconds(start)},setpts=PTS-STARTPTS,${picture}[v0]`,
    `[0:v]trim=start=${seconds(end)},setpts=PTS-STARTPTS,${picture}[v1]`,
  ];
  if (!hasAudio) {
    return `${video.join(";")};[v0][v1]concat=n=2:v=1:a=0[v]`;
  }
  const audio = [
    `[0:a]atrim=start=0:end=${seconds(start)},asetpts=PTS-STARTPTS[a0]`,
    `[0:a]atrim=start=${seconds(end)},asetpts=PTS-STARTPTS[a1]`,
  ];
  return `${video.join(";")};${audio.join(";")};[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`;
}

function seconds(value: number): string {
  return value.toFixed(3);
}

function stderrTail(stderr: string): string {
  const text = stderr.trim();
  return text.slice(-500) || "ffmpeg could not cut that video.";
}
