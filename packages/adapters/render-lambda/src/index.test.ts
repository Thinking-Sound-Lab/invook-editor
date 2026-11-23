// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId, adapterId } from "./index.js";

describe("@invook/render-lambda", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/render-lambda");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual(["@invook/ports"]);
  });
  it("names the adapter", () => {
    expect(adapterId).toBe("render-lambda");
  });
});
