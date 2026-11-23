// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/renderer" as const;

export { CHROME_PINS, CHROME_VERSION } from "./browser/pin.js";
export { ensureChrome } from "./browser/chrome.js";
export { CHROME_ARGS } from "./browser/launch.js";
export type { CaptureKind } from "./browser/launch.js";
export {
  type LocalAsset,
  type RenderSource,
  compositionHtml,
  prepareComposition,
} from "./compose.js";
export { assertEvenFrameSize, silentVideoArguments } from "./ffmpeg/encode.js";
export { createProcessFfmpegRunner, assertH264Encoder, ffmpegVersion } from "./ffmpeg/runner.js";
export type { FfmpegRunner } from "./ffmpeg/runner.js";
export { captureFrames, renderStill, renderVideo } from "./render.js";
export type { RenderMetadata, RenderOptions, StillResult, VideoResult } from "./render.js";
