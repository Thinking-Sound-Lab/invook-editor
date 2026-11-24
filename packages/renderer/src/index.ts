// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/renderer" as const;

export { CHROME_PINS, CHROME_VERSION } from "./browser/pin.js";
export { ensureChrome } from "./browser/chrome.js";
export {
  AWS_CREDENTIAL_ENV,
  CHROME_ARGS,
  chromeEnvironment,
  chromeLaunchArgs,
  chromePreviewArgs,
} from "./browser/launch.js";
export type { CaptureKind } from "./browser/launch.js";
export {
  type LocalAsset,
  type RenderSource,
  compositionHtml,
  prepareComposition,
  previewHtml,
} from "./compose.js";
export { assertEvenFrameSize, silentVideoArguments } from "./ffmpeg/encode.js";
export { createProcessFfmpegRunner, assertH264Encoder, ffmpegVersion } from "./ffmpeg/runner.js";
export type { FfmpegRunner } from "./ffmpeg/runner.js";
export { dropSpanMedia, parseProbe, readMediaInfo, trimMedia } from "./ffmpeg/cut.js";
export type { CutMedia, MediaInfo } from "./ffmpeg/cut.js";
export {
  CPU_SLOW_FRAMES_PER_SECOND,
  captureFrames,
  renderDocumentStill,
  renderFrameRange,
  renderFrames,
  renderStill,
  renderVideo,
  timeSampleFrames,
  withPreview,
} from "./render.js";
export type {
  DocumentScene,
  DocumentStillRequest,
  RenderMetadata,
  RenderOptions,
  SampleFrameTiming,
  StillResult,
  VideoResult,
} from "./render.js";
export { readImageArchive, readPngInfo, storedName } from "./frames/archive.js";
export type { ImageArchive, PngInfo } from "./frames/archive.js";
export { JPEG_QUALITY, OPAQUE_FRAME_TRANSPORT, opaqueFrameTransport } from "./frames/transport.js";
export type { OpaqueFrameTransport } from "./frames/transport.js";
export {
  EXTRACTED_AUDIO_RATE,
  PROXY_KEYFRAME_SECONDS,
  PROXY_MAX_HEIGHT,
  audioExtractArguments,
  opaqueProxyFilter,
  proxyGop,
  proxyPictureHeight,
  sequenceProxyArguments,
  stackedAlphaFilter,
  videoProxyArguments,
} from "./ffmpeg/proxy.js";
export { buildIngestArtifacts } from "./ffmpeg/ingest.js";
export type { IngestArtifact } from "./ffmpeg/ingest.js";
export { framesInChunk, planRender, DEFAULT_CHUNK_FRAMES } from "./plan.js";
export type {
  PlanOptions,
  PlannedImage,
  PlannedSceneFile,
  PlannedVideo,
  RenderChunk,
  RenderPlan,
} from "./plan.js";
