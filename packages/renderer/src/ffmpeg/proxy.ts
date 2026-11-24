// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Preview proxies are at most 720 pixels tall, with a keyframe about every half second. */
export const PROXY_MAX_HEIGHT = 720;
export const PROXY_KEYFRAME_SECONDS = 0.5;
export const EXTRACTED_AUDIO_RATE = 48_000;

export function proxyPictureHeight(sourceHeight: number): number {
  const capped = Math.min(PROXY_MAX_HEIGHT, Math.max(2, sourceHeight));
  return capped % 2 === 0 ? capped : capped - 1;
}

export function proxyGop(fps: number): number {
  return Math.max(1, Math.round(fps * PROXY_KEYFRAME_SECONDS));
}

/** Colour on top, premultiplied, and the alpha channel as greyscale underneath. */
export function stackedAlphaFilter(pictureHeight: number): string {
  return [
    `[0:v]format=rgba,scale=-2:${pictureHeight}:flags=bilinear,split[color][alpha]`,
    "[color]premultiply=inplace=1,format=yuv420p[top]",
    "[alpha]format=rgba,alphaextract,format=yuv420p[bottom]",
    "[top][bottom]vstack=inputs=2,format=yuv420p",
  ].join(";");
}

export function opaqueProxyFilter(pictureHeight: number, fps: number): string {
  return `scale=-2:${pictureHeight}:flags=bilinear,format=yuv420p,fps=${fps}`;
}

export function videoProxyArguments(options: {
  inputPath: string;
  outputPath: string;
  fps: number;
  pictureHeight: number;
  stackedAlpha: boolean;
}): string[] {
  const gop = String(proxyGop(options.fps));
  const video = options.stackedAlpha
    ? ["-filter_complex", stackedAlphaFilter(options.pictureHeight)]
    : ["-vf", opaqueProxyFilter(options.pictureHeight, options.fps)];
  return [
    "-y",
    "-i",
    options.inputPath,
    ...video,
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-g",
    gop,
    "-keyint_min",
    gop,
    "-sc_threshold",
    "0",
    "-bf",
    "0",
    "-fps_mode",
    "cfr",
    "-r",
    String(options.fps),
    options.outputPath,
  ];
}

export function sequenceProxyArguments(options: {
  pattern: string;
  outputPath: string;
  fps: number;
  pictureHeight: number;
  stackedAlpha: boolean;
}): string[] {
  const gop = String(proxyGop(options.fps));
  const video = options.stackedAlpha
    ? ["-filter_complex", stackedAlphaFilter(options.pictureHeight)]
    : ["-vf", opaqueProxyFilter(options.pictureHeight, options.fps)];
  return [
    "-y",
    "-framerate",
    String(options.fps),
    "-start_number",
    "1",
    "-i",
    options.pattern,
    ...video,
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-g",
    gop,
    "-keyint_min",
    gop,
    "-sc_threshold",
    "0",
    "-bf",
    "0",
    "-fps_mode",
    "cfr",
    "-r",
    String(options.fps),
    options.outputPath,
  ];
}

export function audioExtractArguments(inputPath: string, outputPath: string): string[] {
  return [
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-c:a",
    "aac",
    "-b:a",
    "160k",
    "-ar",
    String(EXTRACTED_AUDIO_RATE),
    "-ac",
    "2",
    outputPath,
  ];
}
