// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { chromeEnvironment, chromeLaunchArgs } from "./launch.js";

describe("chrome launch", () => {
  it("pins SwiftShader on both capture paths and keeps HOME", () => {
    for (const kind of ["begin-frame", "screenshot"] as const) {
      const args = chromeLaunchArgs(kind);
      expect(args).toEqual(
        expect.arrayContaining([
          "--use-gl=angle",
          "--use-angle=swiftshader",
          "--enable-unsafe-swiftshader",
          "--enable-webgl",
          "--ignore-gpu-blocklist",
          "--ozone-platform=headless",
        ]),
      );
    }
    expect(chromeEnvironment()).toBe(process.env);
  });

  it("gives begin-frame flags only to the begin-frame process", () => {
    expect(chromeLaunchArgs("begin-frame")).toEqual(
      expect.arrayContaining([
        "--enable-begin-frame-control",
        "--run-all-compositor-stages-before-draw",
      ]),
    );
    expect(chromeLaunchArgs("screenshot")).not.toContain("--enable-begin-frame-control");
    expect(chromeLaunchArgs("screenshot")).not.toContain("--run-all-compositor-stages-before-draw");
  });
});
