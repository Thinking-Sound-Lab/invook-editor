// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packageId } from "./index.js";

describe("@invook/scene-kit", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/scene-kit");
  });
});
