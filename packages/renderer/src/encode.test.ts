// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { assertEvenFrameSize, silentVideoArguments } from "./ffmpeg/encode.js";
import { createProcessFfmpegRunner } from "./ffmpeg/runner.js";

describe("silent video encoding", () => {
  it("uses a closed GOP, no audio and a keyframe at the start", () => {
    expect(silentVideoArguments({ fps: 24, gop: 24, outputPath: "out.mp4" })).toEqual(
      expect.arrayContaining([
        "-an",
        "-c:v",
        "libx264",
        "-g",
        "24",
        "-keyint_min",
        "24",
        "-bf",
        "0",
        "-flags",
        "+cgop",
      ]),
    );
    expect(silentVideoArguments({ fps: 24, gop: 24, outputPath: "out.mp4" })).toContain("png");
    expect(silentVideoArguments({ fps: 24, gop: 24, outputPath: "out.mp4" }).join(" ")).not.toMatch(
      /mjpeg|q:v/,
    );
    expect(() => assertEvenFrameSize(320, 180)).not.toThrow();
    expect(() => assertEvenFrameSize(321, 180)).toThrow(/even dimensions/);
  });

  it("runs the system ffmpeg as a separate process", async () => {
    const runner = createProcessFfmpegRunner();
    const result = await runner.exec(["-version"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("ffmpeg version");
  });
});
