// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { TimelineError } from "./errors.js";
import { opacityAtFrame } from "./opacity.js";
import { assertAcceptedFrameRate, frameToSeconds, localFrame, secondsToFrame } from "./time.js";

describe("time", () => {
  it("accepts the milestone frame rates and rejects others", () => {
    expect(() => assertAcceptedFrameRate({ numerator: 30, denominator: 1 })).not.toThrow();
    expect(() => assertAcceptedFrameRate({ numerator: 30000, denominator: 1001 })).toThrow(
      TimelineError,
    );
  });

  it("snaps seconds to the nearest frame", () => {
    const fps = { numerator: 30, denominator: 1 };
    expect(secondsToFrame(1, fps)).toBe(30);
    expect(secondsToFrame(1 / 30, fps)).toBe(1);
    expect(frameToSeconds(15, fps)).toBe(0.5);
  });

  it("computes local frames from start, speed and source in", () => {
    expect(localFrame(40, 10, 2, 5)).toBe(65);
  });
});

describe("opacity", () => {
  it("fades in and out linearly", () => {
    const enter = { type: "fade" as const, duration: 10 };
    const exit = { type: "fade" as const, duration: 10 };
    expect(opacityAtFrame(0, 30, 1, enter, exit)).toBe(0);
    expect(opacityAtFrame(5, 30, 1, enter, exit)).toBeCloseTo(0.5);
    expect(opacityAtFrame(15, 30, 1, enter, exit)).toBe(1);
    expect(opacityAtFrame(25, 30, 0.5, enter, exit)).toBeCloseTo(0.25);
  });
});
