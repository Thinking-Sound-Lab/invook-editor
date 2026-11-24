// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { correctedMediaTime, driftSeconds } from "./preview.js";

describe("drift correction", () => {
  it("leaves a picture that is inside one frame alone", () => {
    expect(correctedMediaTime(1, 1.01, 0.0417)).toBeNull();
    expect(Math.abs(driftSeconds(1, 1.01))).toBeLessThan(0.0417);
  });

  it("pulls a picture back when it is more than one frame off the master", () => {
    expect(correctedMediaTime(2, 1, 1 / 24)).toBe(1);
  });
});
