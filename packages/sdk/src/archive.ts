// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type TarEntry = {
  name: string;
  bytes: Uint8Array;
};

const BLOCK = 512;

/** Uncompressed ustar. PNG frames are already compressed, so the archive is stored. */
export function packTar(entries: readonly TarEntry[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const entry of entries)
    parts.push(
      tarHeader(entry.name, entry.bytes.byteLength),
      entry.bytes,
      padding(entry.bytes.byteLength),
    );
  parts.push(new Uint8Array(BLOCK * 2));
  const size = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.byteLength;
  }
  return out;
}

export function tarHeader(name: string, size: number): Uint8Array {
  const header = new Uint8Array(BLOCK);
  writeText(header, 0, name, 100);
  writeText(header, 100, "0000644\0", 8);
  writeText(header, 108, "0000000\0", 8);
  writeText(header, 116, "0000000\0", 8);
  writeOctal(header, 124, size, 12);
  writeOctal(header, 136, 0, 12);
  for (let index = 148; index < 156; index += 1) header[index] = 32;
  header[156] = "0".charCodeAt(0);
  writeText(header, 257, "ustar\0", 6);
  writeText(header, 263, "00", 2);
  let sum = 0;
  for (const byte of header) sum += byte;
  writeOctal(header, 148, sum, 7);
  header[155] = 32;
  return header;
}

export function padding(size: number): Uint8Array {
  const extra = (BLOCK - (size % BLOCK)) % BLOCK;
  return new Uint8Array(extra);
}

function writeText(target: Uint8Array, offset: number, text: string, length: number): void {
  const bytes = new TextEncoder().encode(text);
  target.set(bytes.subarray(0, length), offset);
}

function writeOctal(target: Uint8Array, offset: number, value: number, length: number): void {
  const text = value.toString(8).padStart(length - 1, "0");
  writeText(target, offset, text, length - 1);
  target[offset + length - 1] = 0;
}
