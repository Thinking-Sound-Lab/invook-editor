// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { BlobStore } from "@invook/ports";
import type { FfmpegRunner } from "@invook/renderer";
import { elapsed, errorFields, type Logger } from "./log.js";

/** One encoder per API process. Share an in-flight encode across range requests. */
export class PreviewFiles {
  private readonly files = new Map<string, Promise<string>>();
  private queue = Promise.resolve();

  constructor(
    private readonly runner: FfmpegRunner,
    private readonly root: string,
    private readonly log: Logger,
  ) {}

  get(
    blobs: BlobStore,
    projectId: string,
    assetId: string,
    original: () => Promise<string>,
  ): Promise<string> {
    const key = `assets/${projectId}/${assetId}/preview-v1.mp4`;
    const known = this.files.get(key);
    if (known) return known;
    const file = this.prepare(blobs, key, assetId, original);
    this.files.set(key, file);
    void file.catch((error: unknown) => {
      this.files.delete(key);
      this.log.error("preview.failed", { assetId, ...errorFields(error) });
    });
    return file;
  }

  private async prepare(
    blobs: BlobStore,
    key: string,
    assetId: string,
    original: () => Promise<string>,
  ): Promise<string> {
    const directory = join(this.root, "previews");
    await mkdir(directory, { recursive: true });
    const path = join(directory, encodeURIComponent(assetId) + ".mp4");
    const stored = await blobs.get(key);
    if (stored) {
      await writeFile(path, stored.body);
      return path;
    }
    const generate = this.queue.then(async () => {
      const started = performance.now();
      const pending = path + ".part.mp4";
      const result = await this.runner.exec([
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-threads",
        "2",
        "-i",
        await original(),
        "-map",
        "0:v:0",
        "-map",
        "0:a:0?",
        "-map_metadata",
        "-1",
        "-vf",
        "scale=w='min(if(gt(iw,ih),1280,720),iw)':h='min(if(gt(iw,ih),720,1280),ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-threads",
        "2",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "23",
        "-maxrate",
        "2500k",
        "-bufsize",
        "5M",
        "-force_key_frames",
        "expr:gte(t,n_forced*0.5)",
        "-vsync",
        "vfr",
        "-c:a",
        "aac",
        "-b:a",
        "128k",
        "-movflags",
        "+faststart",
        pending,
      ]);
      if (result.code !== 0)
        throw new Error("Could not encode the editing preview: " + result.stderr);
      const bytes = await readFile(pending);
      await blobs.put(key, bytes, "video/mp4");
      await rename(pending, path);
      this.log.info("preview.ready", { assetId, bytes: bytes.length, ms: elapsed(started) });
    });
    // A rejected request still releases the encoder for the next project.
    this.queue = generate.then(
      () => undefined,
      () => undefined,
    );
    await generate;
    return path;
  }
}
