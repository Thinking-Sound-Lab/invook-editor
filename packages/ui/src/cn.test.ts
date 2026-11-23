// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { cn } from "./cn.js";
import { packageId } from "./index.js";

describe("@invook/ui", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/ui");
  });

  it("joins class names and drops false values", () => {
    expect(cn("px-2", false, "px-3")).toBe("px-3");
  });
});
