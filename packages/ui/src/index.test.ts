// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { cn } from "./lib/utils.js";

describe("@invook/ui", () => {
  it("joins class names and lets the later Tailwind class win", () => {
    expect(cn("px-2", false, "px-3")).toBe("px-3");
  });
});
