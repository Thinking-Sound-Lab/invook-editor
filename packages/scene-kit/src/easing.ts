// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type Easing = (progress: number) => number;

export function linear(progress: number): number {
  return progress;
}

export function easeIn(progress: number): number {
  return progress * progress;
}

export function easeOut(progress: number): number {
  return 1 - (1 - progress) * (1 - progress);
}

export function easeInOut(progress: number): number {
  if (progress < 0.5) return 2 * progress * progress;
  return 1 - (-2 * progress + 2) ** 2 / 2;
}

const NAMED: Record<string, Easing> = {
  linear,
  "ease-in": easeIn,
  "ease-out": easeOut,
  "ease-in-out": easeInOut,
};

/** CSS timing-function string for a named ease or a unit-square cubic bezier. */
export function cssEasing(
  ease: string | readonly [number, number, number, number] | undefined,
): string {
  if (!ease || ease === "linear") return "linear";
  if (typeof ease === "string") {
    if (ease === "ease-in") return "cubic-bezier(0.42, 0, 1, 1)";
    if (ease === "ease-out") return "cubic-bezier(0, 0, 0.58, 1)";
    if (ease === "ease-in-out") return "cubic-bezier(0.42, 0, 0.58, 1)";
    return ease;
  }
  const [x1, y1, x2, y2] = ease;
  return `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;
}

export function easingByName(name: string | undefined): Easing {
  if (!name) return linear;
  return NAMED[name] ?? linear;
}

/**
 * Unit-square cubic bezier. x1 and x2 are the control-point x coordinates
 * and must lie in [0, 1], matching CSS.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Easing {
  return (progress: number) => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    let low = 0;
    let high = 1;
    for (let step = 0; step < 24; step += 1) {
      const mid = (low + high) / 2;
      const x = sampleBezier(mid, x1, x2);
      if (x < progress) low = mid;
      else high = mid;
    }
    return sampleBezier((low + high) / 2, y1, y2);
  };
}

function sampleBezier(t: number, p1: number, p2: number): number {
  const inverse = 1 - t;
  return 3 * inverse * inverse * t * p1 + 3 * inverse * t * t * p2 + t * t * t;
}
