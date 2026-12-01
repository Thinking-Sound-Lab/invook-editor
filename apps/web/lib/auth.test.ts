// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { safeNext } from "./auth.js";

describe("safeNext", () => {
  it("follows a same-site path with its query, such as the CLI pairing link", () => {
    expect(safeNext("/profile?code=AB12-CD34")).toBe("/profile?code=AB12-CD34");
    expect(safeNext("/cut")).toBe("/cut");
  });

  it("sends anything else to the dashboard instead of another site", () => {
    for (const next of [
      null,
      "",
      "https://evil.example",
      "//evil.example",
      "/\\evil.example",
      "cut",
    ]) {
      expect(safeNext(next)).toBe("/dashboard");
    }
  });
});
