// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Fade } from "./document.js";

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Opacity of a clip at a local frame. Enter and exit fades are linear.
 * Keyframe tracks are Milestone 6; this is the static opacity plus fades.
 */
export function opacityAtFrame(
  localFrameIndex: number,
  duration: number,
  opacity: number,
  enter: Fade | undefined,
  exit: Fade | undefined,
): number {
  let multiplier = 1;
  if (enter && enter.duration > 0) {
    multiplier *= clamp01(localFrameIndex / enter.duration);
  }
  if (exit && exit.duration > 0) {
    const remaining = duration - localFrameIndex;
    multiplier *= clamp01(remaining / exit.duration);
  }
  return opacity * multiplier;
}
