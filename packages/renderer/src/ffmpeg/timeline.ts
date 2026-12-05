// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MediaInfo } from "./probe.js";
import { parseProbe } from "./probe.js";
import type { FfmpegRunner } from "./runner.js";

export type RenderSource = {
  readonly id: string;
  readonly path: string;
  readonly info: MediaInfo;
};

export type RenderClip = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
};

/**
 * How big the export is. `1080p` and `720p` cap the short side of the picture
 * (a phone video at 1080p is 1080x1920); `source` keeps the first clip's size.
 */
export type RenderSize = "720p" | "1080p" | "source";

/**
 * Parts of a render kept between renders, and the parts being rendered now.
 * Share one cache between the renders of a project, so a part is rendered
 * once however many exports want it.
 */
export type PartCache = {
  readonly directory: string;
  readonly pending: Map<string, Promise<string>>;
};

export function createPartCache(directory: string): PartCache {
  return { directory, pending: new Map() };
}

/** A fade this long at each end of a clip removes the click where two clips join. */
const JOIN_FADE_SECONDS = 0.012;
const SAMPLE_RATE = 48_000;
/** Clips of one source closer than this are decoded in one go rather than seeking past the gap. */
const MAX_GAP_SECONDS = 2;
/** A part is at most this long, so a trim re-renders a few seconds, not the whole take. */
const MAX_PART_SECONDS = 8;
/** Change this when the part encode changes, so old cached parts are not reused. */
const PART_FORMAT = "x264-veryfast-crf20-pcm48k-v1";
/** Cached parts no render has used for this long are deleted. */
const STALE_PART_MS = 60 * 60 * 1000;

/** Probe a file on disk without reading it into memory. */
export async function probeMediaFile(runner: FfmpegRunner, path: string): Promise<MediaInfo> {
  const result = await runner.exec(["-hide_banner", "-i", path]);
  const info = parseProbe(result.stderr);
  if (!info) {
    throw new Error("ffmpeg could not read that video.");
  }
  return info;
}

export type PlannedPiece = {
  /** Source seconds, on the output's frame grid. */
  readonly in: number;
  readonly out: number;
  readonly frames: number;
};

/** One run of clips from one source, rendered by one ffmpeg process. */
export type PlannedPart = {
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
  readonly frames: number;
  readonly pieces: readonly PlannedPiece[];
};

export type RenderPlan = {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly parts: readonly PlannedPart[];
};

/**
 * Split the clips into parts. Every clip boundary is moved to the nearest
 * output frame, so each clip's sound is exactly as long as its picture and
 * the joined video never drifts out of sync. Neighbouring clips of one source
 * share a part when the gap between them is short; a long gap starts a new
 * part, which seeks past it instead of decoding it.
 */
export function planRender(
  sources: readonly RenderSource[],
  clips: readonly RenderClip[],
  size: RenderSize,
): RenderPlan {
  const first = clips[0];
  if (!first) {
    throw new Error("There is nothing on the timeline to render.");
  }
  const byId = new Map(sources.map((source) => [source.id, source]));
  const lead = byId.get(first.sourceId);
  if (!lead) {
    throw new Error(`There is no source video called ${first.sourceId}.`);
  }
  const { width, height } = outputSize(lead.info, size);
  const fps = Math.round(lead.info.fps ?? 30) || 30;
  const parts: {
    sourceId: string;
    start: number;
    end: number;
    frames: number;
    pieces: PlannedPiece[];
  }[] = [];
  for (const clip of clips) {
    if (!byId.has(clip.sourceId)) {
      throw new Error(`There is no source video called ${clip.sourceId}.`);
    }
    const start = Math.round(clip.in * fps) / fps;
    const end = Math.round(clip.out * fps) / fps;
    const frames = Math.round((end - start) * fps);
    if (frames < 1) {
      continue;
    }
    const piece = { in: round6(start), out: round6(end), frames };
    const part = parts.at(-1);
    if (
      part &&
      part.sourceId === clip.sourceId &&
      piece.in >= part.end - 1e-6 &&
      piece.in - part.end < MAX_GAP_SECONDS &&
      part.frames + frames <= MAX_PART_SECONDS * fps
    ) {
      part.pieces.push(piece);
      part.end = piece.out;
      part.frames += frames;
    } else {
      parts.push({
        sourceId: clip.sourceId,
        start: piece.in,
        end: piece.out,
        frames,
        pieces: [piece],
      });
    }
  }
  if (parts.length === 0) {
    throw new Error("Every clip is shorter than one frame, so there is nothing to render.");
  }
  return { width, height, fps, parts };
}

/** The ffmpeg arguments that render one part to `output`: H.264 picture, PCM sound. Exported for tests. */
export function partArgs(
  plan: RenderPlan,
  part: PlannedPart,
  source: RenderSource,
  output: string,
): string[] {
  const { width, height, fps } = plan;
  const filters: string[] = [];
  part.pieces.forEach((piece, index) => {
    const from = seconds(piece.in - part.start);
    const to = seconds(piece.out - part.start);
    const samples = Math.round((piece.frames * SAMPLE_RATE) / fps);
    const length = piece.frames / fps;
    const fade = Math.min(JOIN_FADE_SECONDS, length / 4);
    filters.push(
      `[0:v:0]trim=start=${from}:end=${to},setpts=PTS-STARTPTS,fps=${fps},` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,` +
        // Exactly `frames` frames: repeat the last one if the source runs short.
        `tpad=stop_mode=clone:stop=${piece.frames},trim=end_frame=${piece.frames}[v${index}]`,
    );
    const shape =
      `aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo,` +
      `apad=whole_len=${samples},atrim=end_sample=${samples}`;
    filters.push(
      source.info.hasAudio
        ? `[0:a:0]atrim=start=${from}:end=${to},asetpts=PTS-STARTPTS,${shape},` +
            `afade=t=in:st=0:d=${seconds(fade)},afade=t=out:st=${seconds(length - fade)}:d=${seconds(fade)}[a${index}]`
        : `anullsrc=channel_layout=stereo:sample_rate=${SAMPLE_RATE},${shape}[a${index}]`,
    );
  });
  const pads = part.pieces.map((_, index) => `[v${index}][a${index}]`).join("");
  filters.push(`${pads}concat=n=${part.pieces.length}:v=1:a=1[v][a]`);
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    // Seeking before the input decodes from the keyframe before `start` and
    // drops the frames up to it, so the cut stays frame-accurate.
    "-ss",
    seconds(part.start),
    "-t",
    seconds(part.end - part.start + 1 / fps),
    "-i",
    source.path,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "pcm_s16le",
    "-f",
    "nut",
    output,
  ];
}

/**
 * Render a list of clips from one or more source files to an mp4. Each part
 * is decoded from its own seek point, encoded once, and kept in the cache;
 * the parts are then joined without encoding the picture again, and the
 * sound is encoded once for the whole video.
 */
export async function renderClips(
  runner: FfmpegRunner,
  input: {
    readonly sources: readonly RenderSource[];
    readonly clips: readonly RenderClip[];
    readonly outputPath: string;
    readonly size?: RenderSize;
    readonly cache?: PartCache;
  },
): Promise<MediaInfo> {
  const plan = planRender(input.sources, input.clips, input.size ?? "1080p");
  const scratch = input.cache ? null : await mkdtemp(join(tmpdir(), "invook-parts-"));
  const cache = input.cache ?? createPartCache(scratch!);
  try {
    const files = await renderParts(runner, plan, input.sources, cache);
    const list = join(cache.directory, `join-${process.pid}-${Date.now()}.txt`);
    await writeFile(list, files.map((file) => `file '${file.replace(/'/g, "'\\''")}'`).join("\n"));
    try {
      const result = await runner.exec([
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        list,
        "-map",
        "0:v",
        "-map",
        "0:a",
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-movflags",
        "+faststart",
        input.outputPath,
      ]);
      if (result.code !== 0) {
        throw new Error(result.stderr.trim().slice(-800) || "ffmpeg could not join the parts.");
      }
    } finally {
      await rm(list, { force: true });
    }
    if (input.cache) {
      await forgetStaleParts(input.cache, files);
    }
    return probeMediaFile(runner, input.outputPath);
  } finally {
    if (scratch) {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}

async function renderParts(
  runner: FfmpegRunner,
  plan: RenderPlan,
  sources: readonly RenderSource[],
  cache: PartCache,
): Promise<string[]> {
  await mkdir(cache.directory, { recursive: true });
  const byId = new Map(sources.map((source) => [source.id, source]));
  const files: string[] = [];
  for (const part of plan.parts) {
    const source = byId.get(part.sourceId)!;
    const key = await partKey(plan, part, source);
    files.push(await renderPart(runner, plan, part, source, cache, key));
  }
  return files;
}

/** The part's file in the cache, rendering it unless it is there or already on its way. */
function renderPart(
  runner: FfmpegRunner,
  plan: RenderPlan,
  part: PlannedPart,
  source: RenderSource,
  cache: PartCache,
  key: string,
): Promise<string> {
  const file = join(cache.directory, `${key}.nut`);
  const pending = cache.pending.get(key);
  if (pending) {
    return pending;
  }
  const job = (async () => {
    const existing = await stat(file).catch(() => null);
    if (existing && existing.size > 0) {
      const now = new Date();
      await utimes(file, now, now).catch(() => undefined);
      return file;
    }
    const partial = `${file}.${process.pid}.${Date.now()}.part`;
    const result = await runner.exec(partArgs(plan, part, source, partial));
    if (result.code !== 0) {
      await rm(partial, { force: true });
      throw new Error(
        result.stderr.trim().slice(-800) || "ffmpeg could not render part of the video.",
      );
    }
    await rename(partial, file);
    return file;
  })();
  cache.pending.set(key, job);
  void job.then(
    () => cache.pending.delete(key),
    () => cache.pending.delete(key),
  );
  return job;
}

/** Names a part by everything that changes its pixels or sound, including the source file itself. */
async function partKey(plan: RenderPlan, part: PlannedPart, source: RenderSource): Promise<string> {
  const file = await stat(source.path);
  return createHash("sha256")
    .update(
      JSON.stringify({
        format: PART_FORMAT,
        path: source.path,
        size: file.size,
        modified: file.mtimeMs,
        audio: source.info.hasAudio,
        width: plan.width,
        height: plan.height,
        fps: plan.fps,
        pieces: part.pieces,
      }),
    )
    .digest("hex")
    .slice(0, 32);
}

/** Delete cached parts that this render did not use and nothing has used for an hour. */
async function forgetStaleParts(cache: PartCache, used: readonly string[]): Promise<void> {
  const keep = new Set(used);
  const now = Date.now();
  for (const name of await readdir(cache.directory).catch(() => [] as string[])) {
    const path = join(cache.directory, name);
    if (keep.has(path) || !name.endsWith(".nut")) {
      continue;
    }
    const info = await stat(path).catch(() => null);
    if (info && now - info.mtimeMs > STALE_PART_MS) {
      await rm(path, { force: true });
    }
  }
}

/** One JPEG frame at a source time, no taller than `maxHeight`. */
export async function extractFrame(
  runner: FfmpegRunner,
  input: { readonly path: string; readonly time: number; readonly maxHeight?: number },
): Promise<Uint8Array> {
  const maxHeight = input.maxHeight ?? 540;
  const result = await runner.execBinary([
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    seconds(Math.max(0, input.time)),
    "-i",
    input.path,
    "-frames:v",
    "1",
    "-vf",
    `scale=-2:'min(${maxHeight},ih)'`,
    "-f",
    "image2",
    "-c:v",
    "mjpeg",
    "-q:v",
    "4",
    "pipe:1",
  ]);
  if (result.code !== 0 || result.stdout.byteLength === 0) {
    throw new Error(result.stderr.trim().slice(-400) || "ffmpeg could not read a frame there.");
  }
  return new Uint8Array(result.stdout);
}

/** The picture size for an export: the first clip's source, its short side capped by `size`. */
export function outputSize(
  info: MediaInfo,
  size: RenderSize,
): { readonly width: number; readonly height: number } {
  const width = info.width ?? 1280;
  const height = info.height ?? 720;
  const limit = size === "720p" ? 720 : size === "1080p" ? 1080 : Number.POSITIVE_INFINITY;
  const scale = Math.min(1, limit / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

function seconds(value: number): string {
  return value.toFixed(3);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
