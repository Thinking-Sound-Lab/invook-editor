// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { dropSpanMedia, keepSpansMedia, parseProbe, readMediaInfo, trimMedia } from "./cut.js";
import { createProcessFfmpegRunner } from "./runner.js";

const runner = createProcessFfmpegRunner();

describe("ffmpeg cuts", () => {
  it("trims a span and drops another span so the results are shorter", async () => {
    const source = await colorClip(4);
    const original = await readMediaInfo(runner, source);
    expect(original.durationSeconds).toBeGreaterThan(3.5);

    const trimmed = await trimMedia(runner, { bytes: source, start: 0, end: 1 });
    expect(trimmed.durationSeconds).toBeGreaterThan(0.7);
    expect(trimmed.durationSeconds).toBeLessThan(1.4);
    expect(trimmed.durationSeconds).toBeLessThan(original.durationSeconds);
    expect(trimmed.bytes.byteLength).toBeGreaterThan(0);

    const joined = await dropSpanMedia(runner, { bytes: source, start: 1, end: 3 });
    expect(joined.durationSeconds).toBeGreaterThan(1.6);
    expect(joined.durationSeconds).toBeLessThan(2.5);
    expect(joined.durationSeconds).toBeLessThan(original.durationSeconds);
    expect(joined.hasAudio).toBe(true);

    const kept = await keepSpansMedia(runner, {
      bytes: source,
      spans: [
        { start: 0, end: 1 },
        { start: 3, end: 4 },
      ],
    });
    expect(kept.durationSeconds).toBeGreaterThan(1.6);
    expect(kept.durationSeconds).toBeLessThan(2.4);
    expect(kept.hasAudio).toBe(true);
  });

  it("reads a duration line from ffmpeg", () => {
    const info = parseProbe(
      "Duration: 00:00:04.00, start: 0.000000\nStream #0:0: Video: h264, yuv420p, 160x90, 30 fps\nStream #0:1: Audio: aac",
    );
    expect(info).toEqual({
      durationSeconds: 4,
      width: 160,
      height: 90,
      hasAudio: true,
      fps: 30,
    });
  });
});

async function colorClip(duration: number): Promise<Uint8Array> {
  const directory = await mkdtemp(join(tmpdir(), "invook-color-"));
  try {
    const output = join(directory, "clip.mp4");
    const result = await runner.exec([
      "-y",
      "-hide_banner",
      "-f",
      "lavfi",
      "-i",
      `color=c=blue:s=160x90:d=${duration}:r=30`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${duration}`,
      "-shortest",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      output,
    ]);
    if (result.code !== 0) {
      throw new Error(result.stderr.slice(-500));
    }
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
