// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * What an export draws, shared by the browser exporter. It follows the
 * server's render plan (packages/renderer): the first clip's source sets the
 * frame rate and shape, and every clip edge moves to the nearest output frame
 * so each clip's sound is exactly as long as its picture.
 */

/** `1080p` and `720p` cap the short side of the picture; `source` keeps the first clip's size. */
export type ExportSize = "720p" | "1080p" | "source";

export type ExportClip = { readonly sourceId: string; readonly in: number; readonly out: number };

export type ExportPiece = {
  readonly sourceId: string;
  /** Source seconds, on the output's frame grid. */
  readonly in: number;
  readonly out: number;
  readonly frames: number;
  /** Where the piece starts in the export, in seconds. */
  readonly outputStart: number;
};

export function exportFps(fps: number | null): number {
  return Math.round(fps ?? 30) || 30;
}

/** The export's picture size: the source's shape, its short side capped by `size`, even numbers. */
export function exportDimensions(
  width: number,
  height: number,
  size: ExportSize,
): { readonly width: number; readonly height: number } {
  const limit = size === "720p" ? 720 : size === "1080p" ? 1080 : Number.POSITIVE_INFINITY;
  const scale = Math.min(1, limit / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

/** The clips on the frame grid, each with its frame count and place in the export. Clips under a frame drop out. */
export function planExport(clips: readonly ExportClip[], fps: number): ExportPiece[] {
  const pieces: ExportPiece[] = [];
  let frameCursor = 0;
  for (const clip of clips) {
    const start = Math.round(clip.in * fps) / fps;
    const end = Math.round(clip.out * fps) / fps;
    const frames = Math.round((end - start) * fps);
    if (frames < 1) {
      continue;
    }
    pieces.push({
      sourceId: clip.sourceId,
      in: start,
      out: end,
      frames,
      outputStart: frameCursor / fps,
    });
    frameCursor += frames;
  }
  return pieces;
}

/**
 * Where a display position (u right, v down, both 0 to 1) reads the stored
 * frame, for a frame that must be turned `rotation` degrees clockwise and then
 * mirrored when `flip` is set. Texture t runs down from the frame's first row.
 */
export function textureCoordinate(
  u: number,
  v: number,
  rotation: 0 | 90 | 180 | 270,
  flip: boolean,
): readonly [number, number] {
  const x = flip ? 1 - u : u;
  switch (rotation) {
    case 90:
      return [v, 1 - x];
    case 180:
      return [1 - x, 1 - v];
    case 270:
      return [1 - v, x];
    default:
      return [x, v];
  }
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}
