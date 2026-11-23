// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import type { Writable } from "node:stream";

export type FfmpegExec = {
  code: number;
  stdout: string;
  stderr: string;
};

export type FfmpegBinary = {
  code: number;
  stdout: Buffer;
  stderr: string;
};

export type FfmpegRun = {
  stdin: Writable;
  done: Promise<FfmpegExec>;
  kill: () => void;
};

/** The only place that starts an ffmpeg or ffprobe process. */
export type FfmpegRunner = {
  readonly path: string;
  exec(args: readonly string[]): Promise<FfmpegExec>;
  execBinary(args: readonly string[]): Promise<FfmpegBinary>;
  run(args: readonly string[]): FfmpegRun;
};

export function createProcessFfmpegRunner(
  binary = process.env["INVOOK_FFMPEG"] ?? "ffmpeg",
): FfmpegRunner {
  return {
    path: binary,
    exec(args) {
      return collect(binary, args, false).then((result) => ({
        code: result.code,
        stdout: result.stdout.toString("utf8"),
        stderr: result.stderr,
      }));
    },
    execBinary(args) {
      return collect(binary, args, true);
    },
    run(args) {
      const child = spawn(binary, [...args], { stdio: ["pipe", "ignore", "pipe"] });
      const stderr: Buffer[] = [];
      child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
      const done = new Promise<FfmpegExec>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", (code) => {
          resolve({ code: code ?? 1, stdout: "", stderr: Buffer.concat(stderr).toString("utf8") });
        });
      });
      return {
        stdin: child.stdin,
        done,
        kill() {
          child.kill("SIGKILL");
        },
      };
    },
  };
}

function collect(
  binary: string,
  args: readonly string[],
  binaryStdout: boolean,
): Promise<FfmpegBinary> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [...args], { stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      const body = Buffer.concat(stdout);
      resolve({
        code: code ?? 1,
        stdout: binaryStdout ? body : Buffer.from(body.toString("utf8")),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

export async function assertH264Encoder(runner: FfmpegRunner): Promise<void> {
  const result = await runner.exec(["-hide_banner", "-encoders"]);
  if (result.code !== 0 || !result.stdout.includes("libx264")) {
    throw new Error(
      `${runner.path} has no libx264 encoder. Use the pinned GPL build in third_party/ffmpeg.`,
    );
  }
}

export async function ffmpegVersion(runner: FfmpegRunner): Promise<string> {
  const result = await runner.exec(["-version"]);
  return result.stdout.split("\n")[0] ?? runner.path;
}
