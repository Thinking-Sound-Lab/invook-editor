// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packageId } from "./index.js";

describe("@invook/subtitles", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/subtitles");
  });
});
