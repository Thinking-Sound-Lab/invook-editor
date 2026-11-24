// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { composition, main, packageId } from "./index.js";

describe("@invook/worker", () => {
  it("identifies the package and stays disconnected", () => {
    expect(packageId).toBe("@invook/worker");
    expect(main()).toEqual({ status: "not-configured" });
  });

  it("wires worker adapters, including both render and media backends", () => {
    expect(composition.adapters).toEqual([
      "storage-s3",
      "db-postgres",
      "workflow-temporal",
      "render-lambda",
      "render-local",
      "media-lambda",
      "media-local",
      "transcribe-aws",
    ]);
  });
});
