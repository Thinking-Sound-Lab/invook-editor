// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { chmod, readFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { inflateRawSync } from "node:zlib";

/** Extract a zip that uses store or deflate. Entries may not escape `destination`. */
export async function extractZip(zipPath: string, destination: string): Promise<void> {
  const data = await readFile(zipPath);
  const eocd = findEndOfCentralDirectory(data);
  const count = data.readUInt16LE(eocd + 10);
  let offset = data.readUInt32LE(eocd + 16);
  const root = resolve(destination);
  for (let index = 0; index < count; index += 1) {
    if (data.readUInt32LE(offset) !== 0x02014b50)
      throw new Error("The zip central directory is truncated.");
    const flags = data.readUInt16LE(offset + 8);
    const method = data.readUInt16LE(offset + 10);
    const compressedSize = data.readUInt32LE(offset + 20);
    const unixMode = data.readUInt32LE(offset + 38) >>> 16;
    const nameLength = data.readUInt16LE(offset + 28);
    const extraLength = data.readUInt16LE(offset + 30);
    const commentLength = data.readUInt16LE(offset + 32);
    const localOffset = data.readUInt32LE(offset + 42);
    const name = data.toString("utf8", offset + 46, offset + 46 + nameLength);
    offset += 46 + nameLength + extraLength + commentLength;
    if ((flags & 0x1) !== 0) throw new Error(`Zip entry ${name} is encrypted.`);
    if (name.endsWith("/")) {
      await mkdir(safeJoin(root, name), { recursive: true });
      continue;
    }
    if (data.readUInt32LE(localOffset) !== 0x04034b50)
      throw new Error(`Zip entry ${name} has no local header.`);
    const localNameLength = data.readUInt16LE(localOffset + 26);
    const localExtraLength = data.readUInt16LE(localOffset + 28);
    const start = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = data.subarray(start, start + compressedSize);
    const bytes = inflate(method, compressed, name);
    const target = safeJoin(root, name);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
    if ((unixMode & 0o111) !== 0) await chmod(target, unixMode & 0o7777);
  }
}

function inflate(method: number, compressed: Buffer, name: string): Buffer {
  if (method === 0) return Buffer.from(compressed);
  if (method === 8) return inflateRawSync(compressed);
  throw new Error(`Zip entry ${name} uses unsupported method ${method}.`);
}

function safeJoin(root: string, name: string): string {
  const target = resolve(root, name);
  if (target !== root && !target.startsWith(`${root}${sep}`)) {
    throw new Error(`Zip entry ${name} escapes the destination.`);
  }
  return target;
}

function findEndOfCentralDirectory(data: Buffer): number {
  const minimum = Math.max(0, data.length - 22 - 65535);
  for (let offset = data.length - 22; offset >= minimum; offset -= 1) {
    if (data.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("The zip has no end-of-central-directory record.");
}
