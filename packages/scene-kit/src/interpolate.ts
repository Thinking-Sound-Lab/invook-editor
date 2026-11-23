// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { type Easing, linear } from "./easing.js";

export type Extrapolate = "clamp" | "extend";

export type InterpolateOptions = {
  easing?: Easing;
  extrapolateLeft?: Extrapolate;
  extrapolateRight?: Extrapolate;
};

export function interpolate(
  value: number,
  input: readonly number[],
  output: readonly number[],
  options: InterpolateOptions = {},
): number {
  if (input.length < 2 || input.length !== output.length) {
    throw new Error("interpolate ranges must be the same length and contain at least two points.");
  }
  for (let index = 1; index < input.length; index += 1) {
    const previous = input[index - 1];
    const current = input[index];
    if (previous === undefined || current === undefined || current <= previous) {
      throw new Error("interpolate input must be strictly increasing.");
    }
  }
  const easing = options.easing ?? linear;
  const left = options.extrapolateLeft ?? "clamp";
  const right = options.extrapolateRight ?? "clamp";
  const first = input[0] as number;
  const last = input[input.length - 1] as number;
  if (value < first) return extrapolate(value, 0, input, output, easing, left);
  if (value > last) return extrapolate(value, input.length - 2, input, output, easing, right);
  for (let index = 0; index < input.length - 1; index += 1) {
    const start = input[index] as number;
    const end = input[index + 1] as number;
    if (value <= end) {
      const progress = easing((value - start) / (end - start));
      const from = output[index] as number;
      const to = output[index + 1] as number;
      return from + (to - from) * progress;
    }
  }
  return output[output.length - 1] as number;
}

function extrapolate(
  value: number,
  segment: number,
  input: readonly number[],
  output: readonly number[],
  easing: Easing,
  mode: Extrapolate,
): number {
  const start = input[segment] as number;
  const end = input[segment + 1] as number;
  const from = output[segment] as number;
  const to = output[segment + 1] as number;
  if (mode === "clamp") return value < start ? from : to;
  const progress = easing((value - start) / (end - start));
  return from + (to - from) * progress;
}
