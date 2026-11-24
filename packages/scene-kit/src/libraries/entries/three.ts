// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Clock } from "three";
import { currentClock, registerSeekable } from "../registry.js";

const clocks = new WeakMap<Clock, number>();

Clock.prototype.getElapsedTime = function getElapsedTime(this: Clock): number {
  return currentClock().timeMs / 1000;
};

Clock.prototype.getDelta = function getDelta(this: Clock): number {
  const now = currentClock().timeMs / 1000;
  const previous = clocks.get(this) ?? now;
  clocks.set(this, now);
  return now - previous;
};

registerSeekable(() => {
  // Clock methods read the clock published for this seek.
});

export * from "three";
