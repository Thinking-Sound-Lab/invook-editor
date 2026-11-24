// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId } from "./index.js";

describe("@invook/core", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/core");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual([
      "@invook/ports",
      "@invook/schema",
      "@invook/ops",
      "@invook/contract",
    ]);
  });
});
