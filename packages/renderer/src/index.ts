// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/renderer" as const;

export { createProcessFfmpegRunner } from "./ffmpeg/runner.js";
export type { FfmpegRunner } from "./ffmpeg/runner.js";
export { parseProbe, readMediaInfo } from "./ffmpeg/probe.js";
export type { MediaInfo } from "./ffmpeg/probe.js";
export { extractFrame, probeMediaFile, renderClips, renderPlan } from "./ffmpeg/timeline.js";
export {
  audioPeaks,
  contactSheet,
  detectScenes,
  detectSilences,
  filmstrip,
  parseSceneTimes,
  parseSilences,
  peaksFromPcm,
  speechWavFile,
} from "./ffmpeg/analysis.js";
export type { Filmstrip, Span } from "./ffmpeg/analysis.js";
export type { RenderClip, RenderQuality, RenderSource } from "./ffmpeg/timeline.js";
