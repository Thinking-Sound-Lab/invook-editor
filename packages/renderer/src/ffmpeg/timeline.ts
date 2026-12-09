// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, randomUUID } from "node:crypto";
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
  /** Playback speed, 1 when left out. The sound keeps its pitch. */
  readonly speed?: number | undefined;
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

/**
 * The sound of two pieces overlaps this long at every join, centred on the
 * cut: the piece before plays on 25 ms past its out point while fading out,
 * and the piece after starts 25 ms before its in point while fading in. The
 * picture still cuts on the frame, so the length and sync do not change.
 * The browser's export and preview do the same (apps/web/lib/export-plan.ts).
 */
const JOIN_CROSSFADE_SECONDS = 0.05;
/** The very start and end of the video fade this fast, so they do not click. */
const EDGE_FADE_SECONDS = 0.012;
const SAMPLE_RATE = 48_000;
/**
 * Pieces whose sound one ffmpeg run mixes. A longer cut is mixed in chunks,
 * which keeps each filter graph far under the size of one argument (128 KB
 * on Linux); the chunks are then crossfaded the same way.
 */
const SOUND_CHUNK_PIECES = 120;
/** Clips of one source closer than this are decoded in one go rather than seeking past the gap. */
const MAX_GAP_SECONDS = 2;
/** A part is at most this long, so a trim re-renders a few seconds, not the whole take. */
const MAX_PART_SECONDS = 8;
/** Change this when the part encode changes, so old cached parts are not reused. */
const PART_FORMAT = "x264-veryfast-crf20-picture-v2";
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
  /** Source seconds. At speed 1 they are on the output's frame grid. */
  readonly in: number;
  readonly out: number;
  /** Output frames: the span's length over its speed, in whole frames. */
  readonly frames: number;
  /** Playback speed; left out at 1, so parts cached before speeds existed stay valid. */
  readonly speed?: number;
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
    const speed = clip.speed ?? 1;
    const start = Math.round(clip.in * fps) / fps;
    // At another speed the edge lands on the output grid instead: whole output frames.
    const frames = Math.round(((Math.round(clip.out * fps) / fps - start) * fps) / speed);
    if (frames < 1) {
      continue;
    }
    const end = start + (frames / fps) * speed;
    const piece = {
      in: round6(start),
      out: round6(end),
      frames,
      ...(speed === 1 ? {} : { speed }),
    };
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

/** The ffmpeg arguments that render one part's picture to `output` as H.264. Exported for tests. */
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
    const speed = piece.speed ?? 1;
    filters.push(
      `[0:v:0]trim=start=${from}:end=${to},` +
        (speed === 1 ? "setpts=PTS-STARTPTS" : `setpts=(PTS-STARTPTS)/${speed}`) +
        `,fps=${fps},` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,` +
        // Exactly `frames` frames: repeat the last one if the source runs short.
        `tpad=stop_mode=clone:stop=${piece.frames},trim=end_frame=${piece.frames}[v${index}]`,
    );
  });
  const pads = part.pieces.map((_, index) => `[v${index}]`).join("");
  filters.push(`${pads}concat=n=${part.pieces.length}:v=1:a=0[v]`);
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
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "20",
    "-pix_fmt",
    "yuv420p",
    "-f",
    "nut",
    output,
  ];
}

/** One piece's sound: a source span, exactly as long as its frames. */
export type SoundPiece = {
  readonly sourceId: string;
  /** Source seconds where the piece starts. */
  readonly in: number;
  /** How many samples it plays, at SAMPLE_RATE, after its speed. */
  readonly samples: number;
  /** Playback speed, 1 when left out; the pitch stays. */
  readonly speed?: number;
};

/** Every piece of the plan in playing order, with its length in samples. */
export function soundPieces(plan: RenderPlan): SoundPiece[] {
  return plan.parts.flatMap((part) =>
    part.pieces.map((piece) => ({
      sourceId: part.sourceId,
      in: piece.in,
      samples: Math.round((piece.frames * SAMPLE_RATE) / plan.fps),
      ...(piece.speed ? { speed: piece.speed } : {}),
    })),
  );
}

/**
 * The ffmpeg arguments that mix some pieces' sound into one float WAV, each
 * piece crossfading into the next over the cut (JOIN_CROSSFADE_SECONDS).
 * `lead` and `tail` keep half a crossfade of extra sound at the ends, for a
 * chunk that is crossfaded with its neighbours afterwards; without them the
 * ends fade in and out quickly. The output is the pieces' total length, plus
 * half a crossfade at each kept end. Exported for tests.
 */
export function soundArgs(
  pieces: readonly SoundPiece[],
  sources: readonly RenderSource[],
  ends: { readonly lead: boolean; readonly tail: boolean },
  output: string,
): string[] {
  const half = Math.round((JOIN_CROSSFADE_SECONDS / 2) * SAMPLE_RATE);
  const shape = `aresample=${SAMPLE_RATE},aformat=sample_fmts=fltp:channel_layouts=stereo`;
  const inputs: RenderSource[] = [];
  const uses = new Map<string, number>();
  for (const piece of pieces) {
    const source = sources.find((item) => item.id === piece.sourceId);
    if (!source) {
      throw new Error(`There is no source video called ${piece.sourceId}.`);
    }
    if (source.info.hasAudio && !inputs.includes(source)) {
      inputs.push(source);
    }
    uses.set(piece.sourceId, (uses.get(piece.sourceId) ?? 0) + 1);
  }
  const filters: string[] = inputs.map((source, index) => {
    const count = uses.get(source.id)!;
    const outs = Array.from({ length: count }, (_, use) => `[s${index}_${use}]`).join("");
    return `[${index}:a:0]${shape},${count > 1 ? `asplit=${count}` : "anull"}${outs}`;
  });
  const taken = new Map<string, number>();
  pieces.forEach((piece, index) => {
    const before = index > 0 || ends.lead ? half : 0;
    const after = index < pieces.length - 1 || ends.tail ? half : 0;
    const total = piece.samples + before + after;
    const input = inputs.findIndex((source) => source.id === piece.sourceId);
    let chain: string;
    if (input === -1) {
      chain = `anullsrc=channel_layout=stereo:sample_rate=${SAMPLE_RATE},atrim=end_sample=${total}`;
    } else {
      const use = taken.get(piece.sourceId) ?? 0;
      taken.set(piece.sourceId, use + 1);
      // Output samples cover `speed` times as much source sound.
      const speed = piece.speed ?? 1;
      const from = piece.in - (before / SAMPLE_RATE) * speed;
      const start = Math.max(0, from);
      // Sound before the source starts is silence, so the piece keeps its length.
      const missing = Math.round(((start - from) / speed) * SAMPLE_RATE);
      const end = piece.in + ((piece.samples + after) / SAMPLE_RATE) * speed + 0.05;
      chain =
        `[s${input}_${use}]atrim=start=${exact(start)}:end=${exact(end)},asetpts=PTS-STARTPTS` +
        // atempo changes the speed and keeps the pitch.
        (speed === 1 ? "" : `,atempo=${speed}`) +
        (missing > 0 ? `,adelay=delays=${missing}S:all=1` : "") +
        `,apad=whole_len=${total},atrim=end_sample=${total}`;
    }
    const fade = Math.min(EDGE_FADE_SECONDS, total / SAMPLE_RATE / 4);
    if (before === 0) {
      chain += `,afade=t=in:st=0:d=${exact(fade)}`;
    }
    if (after === 0) {
      chain += `,afade=t=out:st=${exact(total / SAMPLE_RATE - fade)}:d=${exact(fade)}`;
    }
    filters.push(`${chain}[p${index}]`);
  });
  filters.push(...crossfadeChain(pieces.length, (index) => `[p${index}]`, half * 2));
  return [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...inputs.flatMap((source) => ["-i", source.path]),
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[sound]",
    "-c:a",
    "pcm_f32le",
    "-f",
    "wav",
    output,
  ];
}

/** Filters that crossfade `count` labelled streams in turn over `samples`, ending in [sound]. */
function crossfadeChain(
  count: number,
  label: (index: number) => string,
  samples: number,
): string[] {
  if (count === 1) {
    return [`${label(0)}anull[sound]`];
  }
  const filters: string[] = [];
  let previous = label(0);
  for (let index = 1; index < count; index += 1) {
    const next = index === count - 1 ? "[sound]" : `[x${index}]`;
    // Quarter-sine curves on both sides: equal power, so the join keeps its loudness.
    filters.push(`${previous}${label(index)}acrossfade=ns=${samples}:c1=qsin:c2=qsin${next}`);
    previous = next;
  }
  return filters;
}

/**
 * The whole video's sound as one float WAV: every piece crossfaded into the
 * next. Mixed in chunks of SOUND_CHUNK_PIECES, which are then crossfaded.
 */
async function renderSound(
  runner: FfmpegRunner,
  plan: RenderPlan,
  sources: readonly RenderSource[],
  directory: string,
): Promise<string> {
  const pieces = soundPieces(plan);
  // Renders of one project share the folder, so each mix gets a name of its own.
  const stem = join(directory, `sound-${randomUUID()}`);
  const chunks: string[] = [];
  for (let start = 0; start < pieces.length; start += SOUND_CHUNK_PIECES) {
    const chunk = `${stem}-${chunks.length}.wav`;
    const result = await runner.exec(
      soundArgs(
        pieces.slice(start, start + SOUND_CHUNK_PIECES),
        sources,
        { lead: start > 0, tail: start + SOUND_CHUNK_PIECES < pieces.length },
        chunk,
      ),
    );
    chunks.push(chunk);
    if (result.code !== 0) {
      await Promise.all(chunks.map((file) => rm(file, { force: true })));
      throw new Error(result.stderr.trim().slice(-800) || "ffmpeg could not mix the sound.");
    }
  }
  if (chunks.length === 1) {
    return chunks[0]!;
  }
  const output = `${stem}.wav`;
  const half = Math.round((JOIN_CROSSFADE_SECONDS / 2) * SAMPLE_RATE);
  const result = await runner.exec([
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...chunks.flatMap((file) => ["-i", file]),
    "-filter_complex",
    crossfadeChain(chunks.length, (index) => `[${index}:a:0]`, half * 2).join(";"),
    "-map",
    "[sound]",
    "-c:a",
    "pcm_f32le",
    "-f",
    "wav",
    output,
  ]);
  await Promise.all(chunks.map((file) => rm(file, { force: true })));
  if (result.code !== 0) {
    throw new Error(result.stderr.trim().slice(-800) || "ffmpeg could not join the sound.");
  }
  return output;
}

/**
 * Render a list of clips from one or more source files to an mp4. Each part's
 * picture is decoded from its own seek point, encoded once, and kept in the
 * cache; the parts are then joined without encoding the picture again. The
 * sound is mixed for the whole video in one go, crossfading over every join,
 * and encoded once.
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
    const sound = await renderSound(runner, plan, input.sources, cache.directory);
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
        "-i",
        sound,
        "-map",
        "0:v",
        "-map",
        "1:a",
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
      await rm(sound, { force: true });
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

/** Seconds to the microsecond, so a sound edge lands on its sample. */
function exact(value: number): string {
  return value.toFixed(6);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
