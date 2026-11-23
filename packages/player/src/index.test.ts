// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId } from "./index.js";

describe("@invook/player", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/player");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual([
      "@invook/runtime",
      "@invook/audio-plan",
      "@invook/timeline",
      "@invook/ops",
      "@invook/schema",
    ]);
  });
});
