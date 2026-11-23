// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";

/** Stored document version. Migrations in this package read and write it. */
export const SCHEMA_VERSION = 1 as const;

export const frameRateSchema = z
  .object({
    numerator: z.number().int().positive(),
    denominator: z.number().int().positive(),
  })
  .refine(
    (fps) =>
      (fps.numerator === 24 ||
        fps.numerator === 25 ||
        fps.numerator === 30 ||
        fps.numerator === 60) &&
      fps.denominator === 1,
    { message: "The frame rate must be 24, 25, 30 or 60" },
  );

export type FrameRate = z.infer<typeof frameRateSchema>;

export function frameRate(fps: 24 | 25 | 30 | 60): FrameRate {
  return { numerator: fps, denominator: 1 };
}

export function framesPerSecond(fps: FrameRate): number {
  return fps.numerator / fps.denominator;
}

/** Agents send seconds. Stored times are whole frames, rounded to the nearest frame. */
export function secondsToFrames(seconds: number, fps: FrameRate): number {
  if (!Number.isFinite(seconds)) {
    throw new Error("A time must be a finite number of seconds");
  }
  return Math.round(seconds * framesPerSecond(fps));
}

export function framesToSeconds(frames: number, fps: FrameRate): number {
  return frames / framesPerSecond(fps);
}
