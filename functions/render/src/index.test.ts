// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId, handler } from "./index.js";

describe("@invook/function-render", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/function-render");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual(["@invook/renderer"]);
  });
  it("rejects until the handler is implemented", async () => {
    await expect(handler(undefined, undefined)).rejects.toThrow(
      "@invook/function-render is not implemented",
    );
  });
});
