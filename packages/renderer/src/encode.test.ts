// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { assertEvenFrameSize, encodePngFrames, silentVideoArguments } from "./ffmpeg/encode.js";
import { createProcessFfmpegRunner, type FfmpegRunner } from "./ffmpeg/runner.js";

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

  it("fails when ffmpeg closes the pipe instead of waiting for drain", async () => {
    const stdin = new Writable({
      highWaterMark: 1,
      write(_chunk, _encoding, callback) {
        callback(new Error("broken pipe"));
      },
    });
    let killed = false;
    const runner: FfmpegRunner = {
      path: "ffmpeg",
      exec: () => Promise.resolve({ code: 0, stdout: "", stderr: "" }),
      execBinary: () => Promise.resolve({ code: 0, stdout: Buffer.alloc(0), stderr: "" }),
      run: () => ({
        stdin,
        done: new Promise(() => undefined),
        kill() {
          killed = true;
          stdin.destroy();
        },
      }),
    };
    const frames = (async function* () {
      yield Buffer.from("frame");
    })();
    await expect(
      Promise.race([
        encodePngFrames(runner, frames, { fps: 24, gop: 24, outputPath: "out.mp4" }),
        new Promise((_resolve, reject) => {
          setTimeout(() => reject(new Error("hung")), 1000);
        }),
      ]),
    ).rejects.toThrow(/broken pipe|closed its input/);
    expect(killed).toBe(true);
  });

  it("runs the system ffmpeg as a separate process", async () => {
    const runner = createProcessFfmpegRunner();
    const result = await runner.exec(["-version"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("ffmpeg version");
  });
});
