// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("@invook/site", () => {
  it("shares the platform version", () => {
    const packageJson = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as { name: string; version: string; private: boolean };
    expect(packageJson.name).toBe("@invook/site");
    expect(packageJson.version).toBe("0.0.0");
    expect(packageJson.private).toBe(true);
  });
});
