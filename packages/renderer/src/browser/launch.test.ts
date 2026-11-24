// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { AWS_CREDENTIAL_ENV, chromeEnvironment, chromeLaunchArgs } from "./launch.js";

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
    const env = chromeEnvironment({
      HOME: "/home/ubuntu",
      PATH: "/usr/bin",
      AWS_REGION: "ap-south-1",
      AWS_ACCESS_KEY_ID: "AKIA_TEST",
      AWS_SECRET_ACCESS_KEY: "secret",
      AWS_SESSION_TOKEN: "token",
      AWS_SECURITY_TOKEN: "legacy",
      AWS_WEB_IDENTITY_TOKEN_FILE: "/tmp/token",
      AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/creds",
      AWS_CONTAINER_CREDENTIALS_FULL_URI: "http://169.254.170.2/creds",
      AWS_CONTAINER_AUTHORIZATION_TOKEN: "auth",
      AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE: "/tmp/auth",
    });
    expect(env["HOME"]).toBe("/home/ubuntu");
    expect(env["PATH"]).toBe("/usr/bin");
    expect(env["AWS_REGION"]).toBe("ap-south-1");
    for (const name of AWS_CREDENTIAL_ENV) expect(env[name]).toBeUndefined();
    expect(chromeEnvironment()["HOME"]).toBe(process.env["HOME"]);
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
