// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** A value in [0, 1) that depends only on the seed and the draw index. */
export function randomAt(seed: number, index: number): number {
  let state = (seed + Math.imul(index, 0x9e3779b9)) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x7feb352d);
  state = Math.imul(state ^ (state >>> 15), 0x846ca68b);
  state = (state ^ (state >>> 16)) >>> 0;
  return state / 4294967296;
}

export type SeededRandom = {
  /** Draw the next value. The sequence restarts when `reset` is called. */
  next: () => number;
  reset: (frame: number) => void;
};

/**
 * A generator whose sequence is restarted on every frame, mixed with that
 * frame number, so a seek does not depend on earlier frames.
 */
export function createRandom(seed: number): SeededRandom {
  let frame = 0;
  let index = 0;
  return {
    reset(nextFrame: number) {
      frame = nextFrame;
      index = 0;
    },
    next() {
      const value = randomAt(seed ^ frame, index);
      index += 1;
      return value;
    },
  };
}

export function hashSeed(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
