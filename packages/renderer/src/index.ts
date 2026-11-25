// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/renderer" as const;

export { assertH264Encoder, createProcessFfmpegRunner, ffmpegVersion } from "./ffmpeg/runner.js";
export type { FfmpegRunner } from "./ffmpeg/runner.js";
export {
  dropSpanMedia,
  keepSpansMedia,
  parseProbe,
  readMediaInfo,
  trimMedia,
} from "./ffmpeg/cut.js";
export type { CutMedia, MediaInfo } from "./ffmpeg/cut.js";
