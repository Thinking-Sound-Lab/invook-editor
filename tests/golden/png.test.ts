// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { decodePng, encodeRgbaPng } from "./png.js";

describe("png codec", () => {
  it("round-trips an RGBA image", () => {
    const rgba = Buffer.alloc(2 * 2 * 4);
    rgba[0] = 10;
    rgba[1] = 20;
    rgba[2] = 30;
    rgba[3] = 255;
    rgba[7] = 128;
    const decoded = decodePng(encodeRgbaPng(2, 2, rgba));
    expect(decoded.width).toBe(2);
    expect(decoded.height).toBe(2);
    expect(decoded.data.equals(rgba)).toBe(true);
  });
});
