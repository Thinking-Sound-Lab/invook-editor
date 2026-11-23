// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { inflateRawSync } from "node:zlib";

export type ArchiveEntry = {
  name: string;
  bytes: Uint8Array;
};

export type PngInfo = {
  width: number;
  height: number;
  bitDepth: number;
  hasAlpha: boolean;
};

export type ImageArchive = {
  frames: { index: number; name: string; bytes: Uint8Array; png: PngInfo | null }[];
  error: string | null;
  width: number | null;
  height: number | null;
  hasAlpha: boolean;
};

/** Numbered PNG frames from an uncompressed tar or a stored/deflated zip. Paths are ignored. */
export function readImageArchive(bytes: Uint8Array): ImageArchive {
  const entries = isZip(bytes) ? readZip(bytes) : readTar(bytes);
  const numbered = entries
    .map((entry) => ({ ...entry, number: frameNumber(entry.name) }))
    .filter((entry): entry is ArchiveEntry & { number: number } => entry.number !== null)
    .sort((left, right) => left.number - right.number);
  if (numbered.length === 0) {
    return {
      frames: [],
      error: "The archive has no numbered image frames",
      width: null,
      height: null,
      hasAlpha: false,
    };
  }
  const numbers = numbered.map((entry) => entry.number);
  const first = numbers[0] ?? 0;
  const last = numbers[numbers.length - 1] ?? first;
  const present = new Set(numbers);
  const missing: number[] = [];
  for (let value = first; value <= last; value += 1) {
    if (!present.has(value)) missing.push(value);
  }
  if (missing.length > 0) {
    return {
      frames: [],
      error: `The image sequence has a gap in its frame numbers: ${missing.join(", ")}`,
      width: null,
      height: null,
      hasAlpha: false,
    };
  }
  let width: number | null = null;
  let height: number | null = null;
  let hasAlpha = false;
  const frames = [];
  for (const [index, entry] of numbered.entries()) {
    if (entry.bytes.byteLength === 0) {
      frames.push({ index, name: storedName(index), bytes: entry.bytes, png: null });
      continue;
    }
    const png = readPngInfo(entry.bytes);
    if (!png) {
      return {
        frames: [],
        error: `${baseName(entry.name)} is not a PNG`,
        width: null,
        height: null,
        hasAlpha: false,
      };
    }
    if (png.bitDepth !== 8 && png.bitDepth !== 16) {
      return {
        frames: [],
        error: `${baseName(entry.name)} must be 8-bit or 16-bit PNG`,
        width: null,
        height: null,
        hasAlpha: false,
      };
    }
    if (width === null || height === null) {
      width = png.width;
      height = png.height;
    } else if (png.width !== width || png.height !== height) {
      return {
        frames: [],
        error: `${baseName(entry.name)} is ${png.width}×${png.height}; the sequence is ${width}×${height}`,
        width: null,
        height: null,
        hasAlpha: false,
      };
    }
    if (png.hasAlpha) hasAlpha = true;
    frames.push({ index, name: storedName(index), bytes: entry.bytes, png });
  }
  return { frames, error: null, width, height, hasAlpha };
}

export function readPngInfo(bytes: Uint8Array): PngInfo | null {
  if (
    bytes.byteLength < 26 ||
    bytes[0] !== 137 ||
    bytes[1] !== 80 ||
    bytes[2] !== 78 ||
    bytes[3] !== 71
  ) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  const bitDepth = bytes[24] ?? 0;
  const colorType = bytes[25] ?? 0;
  return {
    width,
    height,
    bitDepth,
    hasAlpha: colorType === 4 || colorType === 6 || hasTrns(bytes),
  };
}

export function storedName(index: number): string {
  return `${String(index + 1).padStart(6, "0")}.png`;
}

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b;
}

function readZip(bytes: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  while (offset + 30 < bytes.byteLength && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    const compressed = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
    const dataStart = nameStart + nameLength + extraLength;
    const data = bytes.subarray(dataStart, dataStart + compressed);
    if (method !== 0 && method !== 8 && data.byteLength > 0) {
      throw new Error(`Zip entry ${name} uses an unsupported method`);
    }
    const payload = method === 8 && data.byteLength > 0 ? inflateRawSync(data) : data;
    entries.push({ name, bytes: payload });
    offset = dataStart + compressed;
  }
  return entries;
}

function readTar(bytes: Uint8Array): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  let offset = 0;
  while (offset + 512 <= bytes.byteLength) {
    const header = bytes.subarray(offset, offset + 512);
    if (header.every((value) => value === 0)) break;
    const name = new TextDecoder().decode(header.subarray(0, 100)).replace(/\0.*$/, "");
    const sizeText = new TextDecoder().decode(header.subarray(124, 136)).replace(/\0/g, "").trim();
    const size = Number.parseInt(sizeText || "0", 8);
    const dataStart = offset + 512;
    entries.push({ name, bytes: bytes.subarray(dataStart, dataStart + size) });
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

function frameNumber(name: string): number | null {
  const match = /([0-9]+)\.(png|jpe?g|webp|gif)$/i.exec(baseName(name));
  return match?.[1] ? Number(match[1]) : null;
}

function baseName(name: string): string {
  return name.split("/").pop() ?? name;
}

function hasTrns(bytes: Uint8Array): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 8 <= bytes.byteLength) {
    const length = view.getUint32(offset);
    const type = new TextDecoder().decode(bytes.subarray(offset + 4, offset + 8));
    if (type === "tRNS") return true;
    if (type === "IEND") return false;
    offset += 12 + length;
  }
  return false;
}
