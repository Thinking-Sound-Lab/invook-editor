// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packageId, handler } from "./index.js";

describe("@invook/function-ingest", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/function-ingest");
  });
  it("rejects until the handler is implemented", async () => {
    await expect(handler(undefined, undefined)).rejects.toThrow(
      "@invook/function-ingest is not implemented",
    );
  });
});
