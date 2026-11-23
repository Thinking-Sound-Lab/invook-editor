// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { VisualTransition } from "./document.js";

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * Opacity of a clip at a local frame. A fade is linear over its duration in
 * frames. Keyframe tracks are Milestone 6.
 */
export function opacityAtFrame(
  localFrameIndex: number,
  duration: number,
  opacity: number,
  enter: VisualTransition,
  exit: VisualTransition,
): number {
  let multiplier = 1;
  if (enter.kind === "fade" && enter.duration > 0) {
    multiplier *= clamp01(localFrameIndex / enter.duration);
  }
  if (exit.kind === "fade" && exit.duration > 0) {
    multiplier *= clamp01((duration - localFrameIndex) / exit.duration);
  }
  return opacity * multiplier;
}
