// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FfmpegRunner } from "./runner.js";
import { extractFrame } from "./timeline.js";

/**
 * What the agent can learn from a file without a model: where the sound
 * drops away, where the picture cuts, and a grid of frames to look at.
 */

export type Span = { readonly start: number; readonly end: number };

/**
 * Spans quieter than `noiseDb` for at least `minSeconds`, from ffmpeg's
 * silencedetect. Works on any file with sound, with no speech service.
 */
export async function detectSilences(
  runner: FfmpegRunner,
  input: {
    readonly path: string;
    readonly durationSeconds: number;
    readonly noiseDb?: number;
    readonly minSeconds?: number;
  },
): Promise<Span[]> {
  const noise = input.noiseDb ?? -35;
  const min = input.minSeconds ?? 0.4;
  const result = await runner.exec([
    "-hide_banner",
    "-nostats",
    "-i",
    input.path,
    "-vn",
    "-af",
    `silencedetect=noise=${noise}dB:d=${min}`,
    "-f",
    "null",
    "-",
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr.trim().slice(-400) || "ffmpeg could not read the sound.");
  }
  return parseSilences(result.stderr, input.durationSeconds);
}

export function parseSilences(stderr: string, durationSeconds: number): Span[] {
  const spans: Span[] = [];
  let open: number | null = null;
  for (const line of stderr.split("\n")) {
    const started = /silence_start:\s*(-?[\d.]+)/.exec(line);
    if (started) {
      open = Math.max(0, Number(started[1]));
      continue;
    }
    const ended = /silence_end:\s*([\d.]+)/.exec(line);
    if (ended && open !== null) {
      spans.push({ start: round3(open), end: round3(Number(ended[1])) });
      open = null;
    }
  }
  if (open !== null && durationSeconds > open) {
    spans.push({ start: round3(open), end: round3(durationSeconds) });
  }
  return spans;
}

/** Times where the picture changes shot, from ffmpeg's scene score. 0.3 catches hard cuts. */
export async function detectScenes(
  runner: FfmpegRunner,
  input: { readonly path: string; readonly threshold?: number },
): Promise<number[]> {
  const threshold = input.threshold ?? 0.3;
  const result = await runner.exec([
    "-hide_banner",
    "-nostats",
    "-i",
    input.path,
    "-an",
    "-vf",
    `scale=320:-2,select='gt(scene,${threshold})',showinfo`,
    "-f",
    "null",
    "-",
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr.trim().slice(-400) || "ffmpeg could not read the picture.");
  }
  return parseSceneTimes(result.stderr);
}

export function parseSceneTimes(stderr: string): number[] {
  const times: number[] = [];
  for (const line of stderr.split("\n")) {
    if (!line.includes("Parsed_showinfo")) {
      continue;
    }
    const match = /pts_time:\s*([\d.]+)/.exec(line);
    if (match) {
      times.push(round3(Number(match[1])));
    }
  }
  return times;
}

/**
 * `count` frames spread evenly over [start, end], tiled into one JPEG with
 * `columns` per row, read left to right then down. Returns the image and the
 * source time of each tile in that order.
 */
export async function contactSheet(
  runner: FfmpegRunner,
  input: {
    readonly path: string;
    readonly start: number;
    readonly end: number;
    readonly count: number;
    readonly columns?: number;
    readonly tileWidth?: number;
  },
): Promise<{ readonly jpeg: Uint8Array; readonly times: readonly number[] }> {
  const count = Math.max(1, Math.min(24, Math.round(input.count)));
  const columns = Math.max(1, Math.min(count, input.columns ?? 4));
  const rows = Math.ceil(count / columns);
  const length = Math.max(0, input.end - input.start);
  const times = Array.from({ length: count }, (_, index) =>
    round3(input.start + (length * (index + 0.5)) / count),
  );
  const directory = await mkdtemp(join(tmpdir(), "invook-sheet-"));
  try {
    for (const [index, time] of times.entries()) {
      const frame = await extractFrame(runner, { path: input.path, time, maxHeight: 360 });
      await writeFile(join(directory, `f${String(index).padStart(2, "0")}.jpg`), frame);
    }
    const output = join(directory, "sheet.jpg");
    const width = input.tileWidth ?? 320;
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-framerate",
      "1",
      "-i",
      join(directory, "f%02d.jpg"),
      "-vf",
      `scale=${width}:-2,tile=${columns}x${rows}:padding=4:margin=4:color=black`,
      "-frames:v",
      "1",
      "-q:v",
      "4",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.trim().slice(-400) || "ffmpeg could not build the frame grid.");
    }
    return { jpeg: new Uint8Array(await readFile(output)), times };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** 16 kHz mono wav of the sound, the format speech services expect. */
export async function speechWavFile(runner: FfmpegRunner, path: string): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "invook-wav-"));
  try {
    const wav = join(directory, "speech.wav");
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-i",
      path,
      "-vn",
      "-ac",
      "1",
      "-ar",
      "16000",
      wav,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.trim().slice(-300) || "ffmpeg could not read the sound.");
    }
    return new Uint8Array(await readFile(wav));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export type Filmstrip = {
  /** One JPEG of tiles, read left to right then down. */
  readonly jpeg: Uint8Array;
  /** The source time each tile shows, in tile order; a tile stands for its time until the next. */
  readonly times: readonly number[];
  readonly columns: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
};

/** At most this many thumbnails in one filmstrip. */
const MAX_FILMSTRIP_TILES = 600;
const FILMSTRIP_COLUMNS = 20;

/**
 * Small thumbnails along a video, for drawing it on a timeline, tiled into one
 * JPEG. Only keyframes are decoded, which is far faster than every frame of a
 * 4K phone video; of those, one at least every half second is kept, and each
 * tile's own time is read back from ffmpeg.
 */
export async function filmstrip(
  runner: FfmpegRunner,
  input: {
    readonly path: string;
    readonly durationSeconds: number;
    readonly width: number | null;
    readonly height: number | null;
    readonly tileHeight?: number;
  },
): Promise<Filmstrip> {
  const every = round3(Math.max(0.5, input.durationSeconds / MAX_FILMSTRIP_TILES));
  // Room for every tile the spacing allows; the tile filter leaves the rest black.
  const capacity = Math.max(1, Math.ceil(input.durationSeconds / every) + 1);
  const columns = Math.min(capacity, FILMSTRIP_COLUMNS);
  const rows = Math.ceil(capacity / columns);
  const tileHeight = input.tileHeight ?? 96;
  const aspect = input.width && input.height ? input.width / input.height : 16 / 9;
  const tileWidth = Math.max(2, Math.round((tileHeight * aspect) / 2) * 2);
  const directory = await mkdtemp(join(tmpdir(), "invook-strip-"));
  try {
    const output = join(directory, "strip.jpg");
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-skip_frame",
      "nokey",
      "-i",
      input.path,
      "-an",
      "-vf",
      `select='isnan(prev_selected_t)+gte(t-prev_selected_t,${every})',showinfo,` +
        `scale=${tileWidth}:${tileHeight}:force_original_aspect_ratio=increase,` +
        `crop=${tileWidth}:${tileHeight},tile=${columns}x${rows}`,
      "-frames:v",
      "1",
      "-q:v",
      "6",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.trim().slice(-400) || "ffmpeg could not make the filmstrip.");
    }
    const times = [...result.stderr.matchAll(/Parsed_showinfo.*?pts_time:\s*(-?[\d.]+)/g)]
      .map((match) => round3(Math.max(0, Number(match[1]))))
      .slice(0, capacity);
    return {
      jpeg: new Uint8Array(await readFile(output)),
      times: times.length > 0 ? times : [0],
      columns,
      tileWidth,
      tileHeight,
    };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** Samples per second of the mono sound read for waveform peaks. */
const PEAK_SAMPLE_RATE = 8000;

/**
 * The loudest moment in each slice of the sound, for drawing a waveform:
 * `perSecond` values a second, 0 (silent) to 255 (full scale). A file with no
 * sound gives an empty array.
 */
export async function audioPeaks(
  runner: FfmpegRunner,
  input: { readonly path: string; readonly perSecond: number },
): Promise<Uint8Array> {
  const result = await runner.execBinary([
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input.path,
    "-vn",
    "-ac",
    "1",
    "-ar",
    String(PEAK_SAMPLE_RATE),
    "-f",
    "s16le",
    "-",
  ]);
  if (result.code !== 0) {
    if (/does not contain any stream|matches no streams/i.test(result.stderr)) {
      return new Uint8Array(0);
    }
    throw new Error(result.stderr.trim().slice(-300) || "ffmpeg could not read the sound.");
  }
  return peaksFromPcm(result.stdout, PEAK_SAMPLE_RATE, input.perSecond);
}

/** Peaks from signed 16-bit little-endian mono samples. */
export function peaksFromPcm(pcm: Uint8Array, sampleRate: number, perSecond: number): Uint8Array {
  const samples = Math.floor(pcm.byteLength / 2);
  const bucket = Math.max(1, Math.round(sampleRate / perSecond));
  const peaks = new Uint8Array(Math.ceil(samples / bucket));
  const view = new DataView(pcm.buffer, pcm.byteOffset, samples * 2);
  for (let index = 0; index < peaks.length; index += 1) {
    const from = index * bucket;
    const to = Math.min(samples, from + bucket);
    let loudest = 0;
    for (let sample = from; sample < to; sample += 1) {
      const value = Math.abs(view.getInt16(sample * 2, true));
      if (value > loudest) {
        loudest = value;
      }
    }
    peaks[index] = Math.min(255, Math.round((loudest / 32768) * 255));
  }
  return peaks;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
