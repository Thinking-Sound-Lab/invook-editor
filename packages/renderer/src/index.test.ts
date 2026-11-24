// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packageId, timeSampleFrames } from "./index.js";

describe("@invook/renderer", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/renderer");
  });

  it("refuses to time an empty sample before launching a browser", async () => {
    await expect(
      timeSampleFrames({
        document: {} as never,
        assets: {},
        scenes: {},
        frames: [],
      }),
    ).rejects.toThrow(/at least one frame/);
  });
});
