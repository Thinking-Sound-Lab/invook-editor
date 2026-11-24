// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { dependsOn, packageId, adapterId } from "./index.js";

describe("@invook/storage-s3", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/storage-s3");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual(["@invook/ports"]);
  });
  it("names the adapter", () => {
    expect(adapterId).toBe("storage-s3");
  });
});
