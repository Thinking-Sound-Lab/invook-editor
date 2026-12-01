// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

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

export type RenderQuality = "preview" | "final";

/** A fade this long at each end of a clip removes the click where two clips join. */
const JOIN_FADE_SECONDS = 0.012;
const PREVIEW_LONG_SIDE = 960;

/** Probe a file on disk without reading it into memory. */
export async function probeMediaFile(runner: FfmpegRunner, path: string): Promise<MediaInfo> {
  const result = await runner.exec(["-hide_banner", "-i", path]);
  const info = parseProbe(result.stderr);
  if (!info) {
    throw new Error("ffmpeg could not read that video.");
  }
  return info;
}

/**
 * Render a list of clips from one or more source files in one encode.
 * The picture size and frame rate follow the first clip's source. Other sources
 * are fitted inside that frame. Sources without sound contribute silence.
 */
export async function renderClips(
  runner: FfmpegRunner,
  input: {
    readonly sources: readonly RenderSource[];
    readonly clips: readonly RenderClip[];
    readonly outputPath: string;
    readonly quality: RenderQuality;
  },
): Promise<MediaInfo> {
  const plan = renderPlan(input.sources, input.clips, input.quality);
  const encode =
    input.quality === "preview"
      ? ["-c:v", "libx264", "-preset", "ultrafast", "-crf", "28"]
      : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"];
  const result = await runner.exec([
    "-y",
    "-hide_banner",
    ...plan.inputs.flatMap((path) => ["-i", path]),
    "-filter_complex",
    plan.filter,
    "-map",
    "[v]",
    "-map",
    "[a]",
    ...encode,
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-movflags",
    "+faststart",
    input.outputPath,
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr.trim().slice(-800) || "ffmpeg could not render the timeline.");
  }
  return probeMediaFile(runner, input.outputPath);
}

/** The ffmpeg inputs and filter graph for a render. Exported for tests. */
export function renderPlan(
  sources: readonly RenderSource[],
  clips: readonly RenderClip[],
  quality: RenderQuality,
): {
  readonly inputs: string[];
  readonly filter: string;
  readonly width: number;
  readonly height: number;
} {
  const first = clips[0];
  if (!first) {
    throw new Error("There is nothing on the timeline to render.");
  }
  const byId = new Map(sources.map((source) => [source.id, source]));
  const lead = byId.get(first.sourceId);
  if (!lead) {
    throw new Error(`There is no source video called ${first.sourceId}.`);
  }
  const { width, height } = outputSize(lead.info, quality);
  const fps = Math.round(lead.info.fps ?? 30) || 30;
  const inputs: string[] = [];
  const inputIndex = new Map<string, number>();
  const parts: string[] = [];
  const pads: string[] = [];
  clips.forEach((clip, index) => {
    const source = byId.get(clip.sourceId);
    if (!source) {
      throw new Error(`There is no source video called ${clip.sourceId}.`);
    }
    let input = inputIndex.get(source.id);
    if (input === undefined) {
      input = inputs.length;
      inputs.push(source.path);
      inputIndex.set(source.id, input);
    }
    const start = seconds(clip.in);
    const end = seconds(clip.out);
    const length = clip.out - clip.in;
    parts.push(
      `[${input}:v:0]trim=start=${start}:end=${end},setpts=PTS-STARTPTS,fps=${fps},` +
        `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
        `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p[v${index}]`,
    );
    const fade = Math.min(JOIN_FADE_SECONDS, length / 4);
    const shape = `aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo`;
    parts.push(
      source.info.hasAudio
        ? `[${input}:a:0]atrim=start=${start}:end=${end},asetpts=PTS-STARTPTS,${shape},` +
            `afade=t=in:st=0:d=${seconds(fade)},afade=t=out:st=${seconds(length - fade)}:d=${seconds(fade)}[a${index}]`
        : `anullsrc=channel_layout=stereo:sample_rate=48000,atrim=end=${seconds(length)},asetpts=PTS-STARTPTS,${shape}[a${index}]`,
    );
    pads.push(`[v${index}][a${index}]`);
  });
  parts.push(`${pads.join("")}concat=n=${clips.length}:v=1:a=1[v][a]`);
  return { inputs, filter: parts.join(";"), width, height };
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

function outputSize(info: MediaInfo, quality: RenderQuality): { width: number; height: number } {
  let width = info.width ?? 1280;
  let height = info.height ?? 720;
  if (quality === "preview") {
    const scale = Math.min(1, PREVIEW_LONG_SIDE / Math.max(width, height));
    width = width * scale;
    height = height * scale;
  }
  return { width: even(width), height: even(height) };
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

function seconds(value: number): string {
  return value.toFixed(3);
}
