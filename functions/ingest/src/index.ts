// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from "node:child_process";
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
  return inspectMedia(event);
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
  const names = archiveNames(bytes);
  const frames = names
    .map((name) => ({ name, number: frameNumber(name) }))
    .filter((entry): entry is { name: string; number: number } => entry.number !== null)
    .sort((left, right) => left.number - right.number);
  if (frames.length === 0) {
    return { ...empty("sequence"), error: "The archive has no numbered image frames" };
  }
  const first = frames[0];
  const expected = frames.map((_, index) => (first ? first.number + index : index));
  const numbers = frames.map((frame) => frame.number);
  if (expected.some((value, index) => value !== numbers[index])) {
    return { ...empty("sequence"), error: "The image sequence has a gap in its frame numbers" };
  }
  const rate = fps === 24 || fps === 25 || fps === 30 || fps === 60 ? frameRate(fps) : null;
  return {
    kind: "sequence",
    durationFrames: frames.length,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: frames.some((frame) => frame.name.endsWith(".png")),
    fps: rate,
    frameCount: frames.length,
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

function archiveNames(bytes: Uint8Array): string[] {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return zipNames(bytes);
  }
  return tarNames(bytes);
}

function zipNames(bytes: Uint8Array): string[] {
  const names: string[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 30 < bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const compressed = view.getUint32(offset + 18, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    names.push(name);
    offset += 30 + nameLength + extraLength + compressed;
  }
  return names;
}

function tarNames(bytes: Uint8Array): string[] {
  const names: string[] = [];
  let offset = 0;
  while (offset + 512 <= bytes.length) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((value) => value === 0)) {
      break;
    }
    const name = new TextDecoder().decode(header.subarray(0, 100)).replace(/\0.*$/, "");
    if (name) {
      names.push(name);
    }
    const sizeText = new TextDecoder().decode(header.subarray(124, 136)).replace(/\0/g, "").trim();
    const size = Number.parseInt(sizeText || "0", 8);
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return names;
}

function frameNumber(name: string): number | null {
  const match = /([0-9]+)\.(png|jpe?g|webp|gif)$/i.exec(name.split("/").pop() ?? "");
  return match?.[1] ? Number(match[1]) : null;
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
