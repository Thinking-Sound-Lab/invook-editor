// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Opaque video frames travel as JPEG at ffmpeg quality 2.
 * The text-over-video golden is what allows this to be the only opaque path.
 * Frames with an alpha channel stay PNG. Raw RGBA is the fallback constant
 * if that golden stops passing.
 */
export const JPEG_QUALITY = 2;

export const OPAQUE_FRAME_TRANSPORT = "jpeg-q2" as const;

export type OpaqueFrameTransport = "jpeg-q2" | "rgba";

export function opaqueFrameTransport(): OpaqueFrameTransport {
  return OPAQUE_FRAME_TRANSPORT;
}
