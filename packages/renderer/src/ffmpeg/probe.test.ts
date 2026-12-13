// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProbe, readMediaInfo } from "./probe.js";
import { createProcessFfmpegRunner } from "./runner.js";

const runner = createProcessFfmpegRunner();

describe("ffmpeg probe", () => {
  it("measures a video held in memory", async () => {
    const info = await readMediaInfo(runner, await colorClip(2));
    expect(info.durationSeconds).toBeGreaterThan(1.9);
    expect(info.durationSeconds).toBeLessThan(2.2);
    expect(info).toMatchObject({ width: 160, height: 90, hasAudio: true, fps: 30 });
  });

  it("reads a duration line from ffmpeg", () => {
    const info = parseProbe(
      "Duration: 00:00:04.00, start: 0.000000\nStream #0:0: Video: h264, yuv420p, 160x90, 30 fps\nStream #0:1: Audio: aac",
    );
    expect(info).toEqual({
      videoCodec: "h264",
      durationSeconds: 4,
      width: 160,
      height: 90,
      hasAudio: true,
      fps: 30,
    });
  });

  it("reports a phone's portrait video upright, as ffmpeg decodes it", () => {
    const iphone =
      "Duration: 00:01:38.30, start: 0.000000\n  Stream #0:0[0x1](und): Video: hevc (Main), yuv420p(tv, bt709), 3840x2160, 22575 kb/s, 30 fps\n    Side data:\n      displaymatrix: rotation of -90.00 degrees\n  Stream #0:1: Audio: aac";
    expect(parseProbe(iphone)).toMatchObject({ width: 2160, height: 3840 });
    const upsideDown = iphone.replace("-90.00", "180.00");
    expect(parseProbe(upsideDown)).toMatchObject({ width: 3840, height: 2160 });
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
