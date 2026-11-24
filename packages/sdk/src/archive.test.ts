// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packTar } from "./archive.js";

describe("packTar", () => {
  it("writes a ustar header and the file bytes", () => {
    const packed = packTar([{ name: "0001.png", bytes: Uint8Array.from([1, 2, 3, 4]) }]);
    const name = new TextDecoder().decode(packed.subarray(0, 8));
    expect(name.startsWith("0001.png")).toBe(true);
    expect(new TextDecoder().decode(packed.subarray(257, 262))).toBe("ustar");
    expect([...packed.subarray(512, 516)]).toEqual([1, 2, 3, 4]);
  });
});
