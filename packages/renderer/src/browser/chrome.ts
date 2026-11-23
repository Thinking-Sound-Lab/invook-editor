// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { homedir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CHROME_PINS, CHROME_VERSION, hostChromeKey } from "./pin.js";
import { extractZip } from "./zip.js";

export async function ensureChrome(explicit?: string): Promise<string> {
  if (explicit) return explicit;
  const fromEnv = process.env["INVOOK_CHROME_PATH"];
  if (fromEnv) return fromEnv;
  const key = hostChromeKey();
  const pin = CHROME_PINS[key];
  if (!pin) {
    throw new Error(
      `chrome-headless-shell ${CHROME_VERSION} has no verified checksum for ${key}. Fetch the archive and record its sha256; do not invent one.`,
    );
  }
  const cache = join(homedir(), ".cache", "invook", "chrome", CHROME_VERSION);
  const binary = join(cache, pin.archiveFolder, pin.binaryName);
  if (await exists(binary)) {
    await chmod(binary, 0o755);
    return binary;
  }
  await mkdir(cache, { recursive: true });
  const directory = await mkdtemp(join(tmpdir(), "invook-chrome-"));
  const zipPath = join(directory, "chrome.zip");
  try {
    await download(pin.url, zipPath);
    const digest = await hashFile(zipPath);
    if (digest !== pin.sha256) {
      throw new Error(
        `chrome-headless-shell checksum mismatch for ${key}. Expected ${pin.sha256}, got ${digest}.`,
      );
    }
    await extractZip(zipPath, cache);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
  if (!(await exists(binary)))
    throw new Error(`chrome-headless-shell did not unpack to ${binary}.`);
  await chmod(binary, 0o755);
  return binary;
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function download(url: string, destination: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok || !response.body) {
    throw new Error(`Could not download ${url}: ${response.status}`);
  }
  await pipeline(
    Readable.fromWeb(response.body as unknown as import("node:stream/web").ReadableStream),
    createWriteStream(destination),
  );
}

async function hashFile(path: string): Promise<string> {
  const { readFile } = await import("node:fs/promises");
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}
