// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  sequenceSourceFrame,
  sourceFrameIndex,
  type RenderGraph,
  type SequenceLayer,
  type VideoLayer,
} from "@invook/timeline";
import type { LocalAsset } from "../compose.js";
import type { FfmpegRunner } from "../ffmpeg/runner.js";
import type { ServedFile } from "../server/loopback.js";
import { readImageArchive, readPngInfo, storedName } from "./archive.js";
import { JPEG_QUALITY, opaqueFrameTransport } from "./transport.js";

export function createFrameServer(options: {
  graph: RenderGraph;
  assets: Record<string, LocalAsset>;
  ffmpeg: FfmpegRunner;
}): (path: string) => Promise<ServedFile | undefined> {
  const cache = new Map<string, ServedFile>();
  const files = new Map<string, string>();
  return async (path) => {
    const cached = cache.get(path);
    if (cached) return cached;
    const parsed = parseFramePath(path);
    if (!parsed) return undefined;
    const layer = options.graph.layers.find((item) => item.id === parsed.clipId);
    if (!layer || (layer.kind !== "video" && layer.kind !== "sequence")) return undefined;
    const served = await serveLayer(layer, parsed.frame, options, files);
    cache.set(path, served);
    return served;
  };
}

function parseFramePath(path: string): { clipId: string; frame: number } | undefined {
  const match = /^\/frames\/([^/]+)\/(\d+)$/.exec(path);
  const clipId = match?.[1];
  const frame = match?.[2];
  if (!clipId || frame === undefined) return undefined;
  return { clipId: decodeURIComponent(clipId), frame: Number(frame) };
}

async function serveLayer(
  layer: VideoLayer | SequenceLayer,
  frame: number,
  options: { assets: Record<string, LocalAsset>; ffmpeg: FfmpegRunner; graph: RenderGraph },
  files: Map<string, string>,
): Promise<ServedFile> {
  if (layer.kind === "sequence") return serveSequence(layer, frame, options);
  return serveVideo(layer, frame, options, files);
}

type FrameOptions = {
  graph: RenderGraph;
  assets: Record<string, LocalAsset>;
  ffmpeg: FfmpegRunner;
};

async function serveSequence(
  layer: SequenceLayer,
  frame: number,
  options: FrameOptions,
): Promise<ServedFile> {
  const index = sequenceSourceFrame({
    timelineFrame: frame,
    start: layer.start,
    speed: layer.speed,
    sourceIn: layer.sourceIn,
    projectFps: options.graph.fps,
    assetFps: layer.assetFps,
    frameCount: layer.frameCount,
    atEnd: layer.atEnd,
  });
  if (index === null) return transparent(layer);
  const png = await sequencePng(options.assets[layer.assetId], index);
  if (!png) throw new Error(`Sequence ${layer.assetId} has no frame ${index}.`);
  const info = readPngInfo(png);
  if (info?.bitDepth === 16) {
    const reduced = await reducePng(options.ffmpeg, png);
    return { body: reduced, type: "image/png" };
  }
  return { body: png, type: "image/png" };
}

async function sequencePng(
  asset: LocalAsset | undefined,
  index: number,
): Promise<Buffer | undefined> {
  const listed = asset?.frames?.find((frame) => frame.index === index);
  if (listed) return Buffer.from(listed.bytes);
  if (!asset) return undefined;
  const bytes = asset.bytes
    ? Buffer.from(asset.bytes)
    : asset.path
      ? await readFile(asset.path)
      : undefined;
  if (!bytes) return undefined;
  if (readPngInfo(bytes) && index === 0) return bytes;
  const archive = readImageArchive(bytes);
  if (archive.error) throw new Error(archive.error);
  const frame = archive.frames.find((item) => item.index === index);
  return frame ? Buffer.from(frame.bytes) : undefined;
}

async function serveVideo(
  layer: VideoLayer,
  frame: number,
  options: { assets: Record<string, LocalAsset>; ffmpeg: FfmpegRunner; graph: RenderGraph },
  files: Map<string, string>,
): Promise<ServedFile> {
  const asset = options.assets[layer.assetId];
  const input = await materialize(layer.assetId, asset, files);
  const index = sourceFrameIndex({
    timelineFrame: frame,
    start: layer.start,
    speed: layer.speed,
    sourceIn: layer.sourceIn,
    projectFps: options.graph.fps,
    assetFps: layer.assetFps,
  });
  const width = Math.max(2, Math.round(layer.box.width * layer.box.scale));
  const height = Math.max(2, Math.round(layer.box.height * layer.box.scale));
  if (layer.hasAlpha || opaqueFrameTransport() === "rgba") {
    const body = await decodeFrame(options.ffmpeg, input, index, width, height, "png");
    return { body, type: "image/png" };
  }
  const body = await decodeFrame(options.ffmpeg, input, index, width, height, "jpeg");
  return { body, type: "image/jpeg" };
}

async function decodeFrame(
  ffmpeg: FfmpegRunner,
  input: string,
  index: number,
  width: number,
  height: number,
  kind: "jpeg" | "png",
): Promise<Buffer> {
  const format = kind === "jpeg" ? "rgb24" : "rgba";
  const codec =
    kind === "jpeg" ? ["-q:v", String(JPEG_QUALITY), "-vcodec", "mjpeg"] : ["-vcodec", "png"];
  const result = await ffmpeg.execBinary([
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    input,
    "-vf",
    `select=eq(n\\,${index}),scale=${width}:${height}:flags=bilinear,format=${format}`,
    "-vsync",
    "vfr",
    "-frames:v",
    "1",
    ...codec,
    "-f",
    "image2pipe",
    "pipe:1",
  ]);
  if (result.code !== 0 || result.stdout.byteLength === 0) {
    throw new Error(`ffmpeg could not decode frame ${index}: ${result.stderr.slice(-500)}`);
  }
  return result.stdout;
}

async function reducePng(ffmpeg: FfmpegRunner, png: Buffer): Promise<Buffer> {
  const directory = await mkdtemp(join(tmpdir(), "invook-png-"));
  const input = join(directory, "in.png");
  const output = join(directory, "out.png");
  try {
    await writeFile(input, png);
    const result = await ffmpeg.exec(["-y", "-i", input, "-pix_fmt", "rgba", output]);
    if (result.code !== 0) throw new Error(result.stderr.slice(-500));
    return await readFile(output);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function materialize(
  id: string,
  asset: LocalAsset | undefined,
  files: Map<string, string>,
): Promise<string> {
  const existing = files.get(id);
  if (existing) return existing;
  if (asset?.path) {
    files.set(id, asset.path);
    return asset.path;
  }
  if (!asset?.bytes) throw new Error(`Video asset ${id} has no bytes.`);
  const directory = await mkdtemp(join(tmpdir(), "invook-media-"));
  const path = join(directory, "source");
  await writeFile(path, asset.bytes);
  files.set(id, path);
  return path;
}

function transparent(layer: SequenceLayer): ServedFile {
  const width = Math.max(1, Math.round(layer.box.width));
  const height = Math.max(1, Math.round(layer.box.height));
  return { body: Buffer.from(emptyPng(width, height)), type: "image/png" };
}

function emptyPng(width: number, height: number): Uint8Array {
  void width;
  void height;
  // A 1×1 clear PNG. The canvas draws it into the clip box.
  return Uint8Array.from([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0,
    0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 15, 4, 0, 9, 251, 3,
    253, 160, 139, 80, 136, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
}

export function sequenceFileName(index: number): string {
  return storedName(index);
}
