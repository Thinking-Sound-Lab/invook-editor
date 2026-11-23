// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { type SceneLibraryClock, registerSeekable } from "./registry.js";

export type Pausable = {
  pause?: () => void;
  seek?: (time: number) => void;
  time?: number;
};

/**
 * Wrap a factory so each animation it returns is paused and later moved to
 * the composition clock. `unit` is the library's own time unit.
 */
export function bindAnimationFactory<Args extends unknown[], Result extends Pausable>(
  create: (...args: Args) => Result,
  unit: "ms" | "s",
): { create: (...args: Args) => Result; unregister: () => void } {
  const animations = new Set<Result>();
  const unregister = registerSeekable((clock) => {
    const time = unit === "ms" ? clock.timeMs : clock.timeMs / 1000;
    for (const animation of animations) {
      if (typeof animation.seek === "function") animation.seek(time);
      else animation.time = time;
    }
  });
  return {
    unregister,
    create(...args) {
      const animation = create(...args);
      animation.pause?.();
      animations.add(animation);
      return animation;
    },
  };
}

export function seekTime(clock: SceneLibraryClock, unit: "ms" | "s"): number {
  return unit === "ms" ? clock.timeMs : clock.timeMs / 1000;
}
