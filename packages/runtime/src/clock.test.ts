// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom

import { describe, expect, it } from "vitest";
import { installClock } from "./clock.js";

describe("installClock", () => {
  it("reports the virtual time and runs each animation frame once per flush", () => {
    const clock = installClock(window);
    clock.setTime(480);
    expect(Date.now()).toBe(480);
    expect(performance.now()).toBe(480);
    const seen: number[] = [];
    requestAnimationFrame((time) => {
      seen.push(time);
      requestAnimationFrame((next) => seen.push(next));
    });
    clock.flush();
    expect(seen).toEqual([480]);
    clock.setTime(960);
    clock.flush();
    expect(seen).toEqual([480, 960]);
    const fired: number[] = [];
    window.setTimeout(() => fired.push(Date.now()), 100);
    clock.flush();
    expect(fired).toEqual([]);
    clock.setTime(1100);
    clock.flush();
    expect(fired).toEqual([1100]);
    clock.restore();
  });
});
