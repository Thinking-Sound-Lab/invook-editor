// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { advanceFrameClock, createFrameClock } from "./frame-clock.js";

describe("advanceFrameClock", () => {
  it("keeps ticks increasing when the composition seeks backwards", () => {
    const clock = createFrameClock();
    const interval = 1000 / 24;
    const ticks = [8, 0, 11, 4].flatMap(() => [
      advanceFrameClock(clock, interval),
      advanceFrameClock(clock, interval),
      advanceFrameClock(clock, interval),
      advanceFrameClock(clock, interval),
    ]);
    for (let index = 1; index < ticks.length; index += 1) {
      const previous = ticks[index - 1] ?? 0;
      const current = ticks[index] ?? 0;
      expect(current).toBeGreaterThan(previous);
    }
  });
});
