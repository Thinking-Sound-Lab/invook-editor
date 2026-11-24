// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from "node:child_process";
import {
  buildIngestArtifacts,
  createProcessFfmpegRunner,
  readImageArchive,
} from "@invook/renderer";
import { frameRate, type FrameRate } from "@invook/schema";

export const packageId = "@invook/function-ingest" as const;

export interface IngestEvent {
  readonly filename: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly sequence?: { readonly fps: number } | null;
}

export interface IngestReport {
  readonly kind: "video" | "audio" | "image" | "sequence" | "font";
  readonly durationFrames: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean;
  readonly hasAlpha: boolean;
  readonly fps: FrameRate | null;
  readonly frameCount: number | null;
  readonly error: string | null;
}

export type FunctionHandler = (event: unknown, context: unknown) => Promise<unknown>;

export const handler: FunctionHandler = async (event) => {
  if (!isEvent(event)) {
    throw new Error("ingest event is required");
  }
  const report = inspectMedia(event);
  if (report.error) return report;
  try {
    const artifacts = await buildIngestArtifacts(
      createProcessFfmpegRunner(process.env["INVOOK_FFMPEG"]),
      {
        bytes: event.bytes,
        kind: report.kind,
        sequenceFps: event.sequence?.fps ?? null,
        hasAudio: report.hasAudio,
        hasAlpha: report.hasAlpha,
        height: report.height,
      },
    );
    return artifacts.length > 0 ? { ...report, artifacts } : report;
  } catch (error) {
    return {
      ...report,
      error: error instanceof Error ? error.message : "Ingest failed",
    };
  }
};

export function inspectMedia(event: IngestEvent): IngestReport {
  if (event.sequence) {
    return inspectSequence(event.bytes, event.sequence.fps);
  }
  const probed = probeWithFfprobe(event.bytes);
  if (probed && probed.width !== 0 && probed.height !== 0) {
    return probed;
  }
  const image = sniffImage(event.bytes, event.contentType);
  if (image) {
    return image;
  }
  if (event.contentType.startsWith("audio/") || isWav(event.bytes)) {
    return {
      kind: "audio",
      durationFrames: wavDurationFrames(event.bytes),
      width: null,
      height: null,
      hasAudio: true,
      hasAlpha: false,
      fps: null,
      frameCount: null,
      error: null,
    };
  }
  if (
    event.contentType.includes("font") ||
    event.filename.endsWith(".ttf") ||
    event.filename.endsWith(".otf")
  ) {
    return empty("font");
  }
  return {
    kind: "video",
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: frameRate(30),
    frameCount: null,
    error: null,
  };
}

function inspectSequence(bytes: Uint8Array, fps: number): IngestReport {
  let archive: ReturnType<typeof readImageArchive>;
  try {
    archive = readImageArchive(bytes);
  } catch (error) {
    return {
      ...empty("sequence"),
      error: error instanceof Error ? error.message : "The archive could not be read",
    };
  }
  if (archive.error || archive.frames.length === 0) {
    return {
      ...empty("sequence"),
      error: archive.error ?? "The archive has no numbered image frames",
    };
  }
  const rate = fps === 24 || fps === 25 || fps === 30 || fps === 60 ? frameRate(fps) : null;
  return {
    kind: "sequence",
    durationFrames: archive.frames.length,
    width: archive.width,
    height: archive.height,
    hasAudio: false,
    hasAlpha: archive.hasAlpha,
    fps: rate,
    frameCount: archive.frames.length,
    error: rate ? null : "Sequence fps must be 24, 25, 30 or 60",
  };
}

function sniffImage(bytes: Uint8Array, contentType: string): IngestReport | null {
  const png = readPng(bytes);
  if (png) {
    return {
      kind: "image",
      durationFrames: null,
      width: png.width,
      height: png.height,
      hasAudio: false,
      hasAlpha: png.hasAlpha,
      fps: null,
      frameCount: null,
      error: null,
    };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const size = jpegSize(bytes);
    return {
      kind: "image",
      durationFrames: null,
      width: size?.width ?? null,
      height: size?.height ?? null,
      hasAudio: false,
      hasAlpha: false,
      fps: null,
      frameCount: null,
      error: null,
    };
  }
  if (
    isGif(bytes) ||
    contentType === "image/gif" ||
    isWebp(bytes) ||
    contentType === "image/webp"
  ) {
    return {
      kind: "image",
      durationFrames: null,
      width: null,
      height: null,
      hasAudio: false,
      hasAlpha: contentType.includes("webp") || isGif(bytes),
      fps: null,
      frameCount: null,
      error: null,
    };
  }
  if (contentType.startsWith("image/")) {
    return {
      kind: "image",
      durationFrames: null,
      width: null,
      height: null,
      hasAudio: false,
      hasAlpha: contentType.includes("png"),
      fps: null,
      frameCount: null,
      error: null,
    };
  }
  return null;
}

function readPng(bytes: Uint8Array): { width: number; height: number; hasAlpha: boolean } | null {
  if (bytes.length < 25 || bytes[0] !== 137 || bytes[1] !== 80) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const colorType = bytes[25] ?? 0;
  return { width, height, hasAlpha: colorType === 4 || colorType === 6 };
}

function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return null;
    }
    const marker = bytes[offset + 1] ?? 0;
    const length = view.getUint16(offset + 2);
    if (marker >= 0xc0 && marker <= 0xc3) {
      return { height: view.getUint16(offset + 5), width: view.getUint16(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

function probeWithFfprobe(bytes: Uint8Array): IngestReport | null {
  const result = spawnSync(
    "ffprobe",
    ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", "-i", "pipe:0"],
    {
      input: Buffer.from(bytes),
    },
  );
  if (result.error || result.status !== 0 || !result.stdout) {
    return null;
  }
  try {
    const parsed = JSON.parse(result.stdout.toString()) as {
      streams?: {
        codec_type?: string;
        width?: number;
        height?: number;
        r_frame_rate?: string;
        pix_fmt?: string;
      }[];
      format?: { duration?: string };
    };
    const video = parsed.streams?.find((stream) => stream.codec_type === "video");
    const audio = parsed.streams?.some((stream) => stream.codec_type === "audio") ?? false;
    const seconds = Number(parsed.format?.duration ?? "0");
    const fps = parseFps(video?.r_frame_rate);
    return {
      kind: video ? "video" : audio ? "audio" : "image",
      durationFrames:
        fps && seconds ? Math.round(seconds * (fps.numerator / fps.denominator)) : null,
      width: video?.width ?? null,
      height: video?.height ?? null,
      hasAudio: audio,
      hasAlpha: video?.pix_fmt?.includes("a") ?? false,
      fps,
      frameCount: null,
      error: null,
    };
  } catch {
    return null;
  }
}

function parseFps(value: string | undefined): FrameRate | null {
  const [num, den] = (value ?? "").split("/").map((part) => Number(part));
  if (num === 24 || num === 25 || num === 30 || num === 60) {
    if (den === 1 || den === undefined) {
      return frameRate(num);
    }
  }
  return null;
}

function wavDurationFrames(bytes: Uint8Array): number | null {
  if (!isWav(bytes) || bytes.length < 44) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const sampleRate = view.getUint32(24, true);
  const byteRate = view.getUint32(28, true);
  if (!sampleRate || !byteRate) {
    return null;
  }
  const data = bytes.length - 44;
  return Math.max(1, Math.round((data / byteRate) * 30));
}

function isWav(bytes: Uint8Array): boolean {
  return ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE");
}

function isGif(bytes: Uint8Array): boolean {
  return ascii(bytes, 0, "GIF8");
}

function isWebp(bytes: Uint8Array): boolean {
  return ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP");
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  return text
    .split("")
    .every((character, index) => bytes[offset + index] === character.charCodeAt(0));
}

function empty(kind: IngestReport["kind"]): IngestReport {
  return {
    kind,
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: null,
    frameCount: null,
    error: null,
  };
}

function isEvent(event: unknown): event is IngestEvent {
  return (
    typeof event === "object" &&
    event !== null &&
    "bytes" in event &&
    "filename" in event &&
    "contentType" in event
  );
}
