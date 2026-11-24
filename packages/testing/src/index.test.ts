// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId } from "./index.js";

describe("@invook/testing", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/testing");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual(["@invook/ports", "@invook/schema"]);
  });
});
