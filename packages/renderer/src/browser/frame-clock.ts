// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/** Begin-frame timestamps for one browser. They never move backwards. */
export type FrameClock = {
  nextTick: number;
};

export function createFrameClock(): FrameClock {
  return { nextTick: 0 };
}

/**
 * The next `frameTimeTicks` value. Composition seeks can go backwards; this
 * clock cannot. Chrome repeats the previous frame when the tick decreases.
 */
export function advanceFrameClock(clock: FrameClock, interval: number): number {
  if (!(interval > 0)) throw new Error("Begin-frame interval has to be greater than 0.");
  const tick = clock.nextTick;
  clock.nextTick = tick + interval;
  return tick;
}
