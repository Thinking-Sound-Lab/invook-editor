// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Writable } from "node:stream";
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
  // write() returns false and never drains when ffmpeg has already closed the
  // pipe, which is what a missing PNG decoder does. Fail that render.
  let inputError: Error | undefined;
  encoding.stdin.on("error", (error: Error) => {
    inputError = error;
  });
  try {
    for await (const frame of frames) {
      if (inputError) throw inputError;
      if (!encoding.stdin.write(frame)) {
        await waitForInput(encoding.stdin, () => inputError);
      }
    }
    if (inputError) throw inputError;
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

function waitForInput(stdin: Writable, inputError: () => Error | undefined): Promise<void> {
  const existing = inputError();
  if (existing) return Promise.reject(existing);
  if (stdin.destroyed || stdin.writableEnded) {
    return Promise.reject(new Error("ffmpeg closed its input before the frames were written."));
  }
  return new Promise((resolve, reject) => {
    const cleanup = (): void => {
      stdin.off("drain", onDrain);
      stdin.off("error", onError);
      stdin.off("close", onClose);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onClose = (): void => {
      cleanup();
      reject(inputError() ?? new Error("ffmpeg closed its input before the frames were written."));
    };
    stdin.once("drain", onDrain);
    stdin.once("error", onError);
    stdin.once("close", onClose);
  });
}
