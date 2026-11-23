// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { FfmpegRunner } from "./runner.js";

/**
 * Frames stay PNG. JPEG q=2 identified the spike's flat test clip, and a
 * synthetic hard edge erred by 12. It is not the transport until a golden of
 * text over a video frame exists. Video clips themselves are Milestone 3.
 */
export function silentVideoArguments(options: {
  fps: number;
  gop: number;
  outputPath: string;
}): string[] {
  const rate = String(options.fps);
  const gop = String(options.gop);
  return [
    "-y",
    "-f",
    "image2pipe",
    "-vcodec",
    "png",
    "-framerate",
    rate,
    "-i",
    "pipe:0",
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-r",
    rate,
    "-g",
    gop,
    "-keyint_min",
    gop,
    "-sc_threshold",
    "0",
    "-bf",
    "0",
    "-flags",
    "+cgop",
    "-movflags",
    "+faststart",
    options.outputPath,
  ];
}

export function assertEvenFrameSize(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width % 2 !== 0 ||
    height % 2 !== 0
  ) {
    throw new Error(`H.264 output needs even dimensions. Received ${width}×${height}.`);
  }
}

export async function encodePngFrames(
  runner: FfmpegRunner,
  frames: AsyncIterable<Buffer>,
  options: { fps: number; gop: number; outputPath: string },
): Promise<void> {
  const encoding = runner.run(silentVideoArguments(options));
  try {
    for await (const frame of frames) {
      if (!encoding.stdin.write(frame)) {
        await new Promise<void>((resolve) => encoding.stdin.once("drain", () => resolve()));
      }
    }
    encoding.stdin.end();
  } catch (error) {
    encoding.kill();
    throw error;
  }
  const result = await encoding.done;
  if (result.code !== 0) {
    throw new Error(`ffmpeg exited ${result.code}: ${result.stderr.slice(-2000)}`);
  }
}
