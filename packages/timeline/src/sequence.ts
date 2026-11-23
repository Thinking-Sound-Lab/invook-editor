// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { FrameRate, SequenceEnd } from "./document.js";
import { framesPerSecond } from "./time.js";

export type SourceFrameInput = {
  timelineFrame: number;
  start: number;
  speed: number;
  sourceIn: number;
  projectFps: FrameRate;
  assetFps: FrameRate;
};

/**
 * Source frame shown at a timeline frame.
 * The latest source frame at or before that time. Frames are not blended.
 * Index 0 is the first frame of the asset.
 */
export function sourceFrameIndex(input: SourceFrameInput): number {
  const projectRate = framesPerSecond(input.projectFps);
  const assetRate = framesPerSecond(input.assetFps);
  const position =
    ((input.timelineFrame - input.start) * input.speed * assetRate) / projectRate + input.sourceIn;
  return Math.max(0, Math.floor(position + 1e-8));
}

/** Seconds into the source media for a timeline frame. This is `currentTime`. */
export function sourceTimeSeconds(input: SourceFrameInput): number {
  const projectRate = framesPerSecond(input.projectFps);
  const assetRate = framesPerSecond(input.assetFps);
  const seconds =
    ((input.timelineFrame - input.start) * input.speed) / projectRate + input.sourceIn / assetRate;
  return Math.max(0, seconds);
}

/**
 * Sequence frame for a timeline frame.
 * `hold` keeps the last frame, `loop` wraps, `none` shows nothing past the end.
 */
export function sequenceSourceFrame(
  input: SourceFrameInput & { frameCount: number; atEnd: SequenceEnd },
): number | null {
  if (!(input.frameCount > 0)) return null;
  const index = sourceFrameIndex(input);
  if (index < input.frameCount) return index;
  if (input.atEnd === "hold") return input.frameCount - 1;
  if (input.atEnd === "loop") return index % input.frameCount;
  return null;
}
