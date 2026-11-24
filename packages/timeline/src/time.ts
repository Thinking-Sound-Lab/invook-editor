// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { ACCEPTED_FRAME_RATES, type FrameRate } from "./document.js";
import { TimelineError } from "./errors.js";

export function framesPerSecond(fps: FrameRate): number {
  return fps.numerator / fps.denominator;
}

export function frameToSeconds(frame: number, fps: FrameRate): number {
  return (frame * fps.denominator) / fps.numerator;
}

export const framesToSeconds = frameToSeconds;

/** Snap a time in seconds to the nearest whole frame. */
export function secondsToFrame(seconds: number, fps: FrameRate): number {
  return Math.round((seconds * fps.numerator) / fps.denominator);
}

export const secondsToFrames = secondsToFrame;

export function frameRatesEqual(left: FrameRate, right: FrameRate): boolean {
  return left.numerator === right.numerator && left.denominator === right.denominator;
}

export function assertAcceptedFrameRate(fps: FrameRate): void {
  const accepted = ACCEPTED_FRAME_RATES.some((rate) => frameRatesEqual(rate, fps));
  if (!accepted) {
    throw new TimelineError(
      "E_FRAME_RATE",
      `Frame rate ${fps.numerator}/${fps.denominator} is not accepted. Use 24, 25, 30 or 60.`,
    );
  }
}

export function localFrame(frame: number, start: number, speed: number, sourceIn: number): number {
  return (frame - start) * speed + sourceIn;
}

export function isActive(frame: number, start: number, duration: number): boolean {
  return frame >= start && frame < start + duration;
}
