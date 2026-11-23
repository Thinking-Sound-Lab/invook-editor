// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { licenceAllowed } from "./check-dependency-licences.mjs";

describe("licenceAllowed", () => {
  it("accepts every identifier on the allowlist", () => {
    for (const identifier of [
      "Apache-2.0",
      "MIT",
      "BSD-2-Clause",
      "BSD-3-Clause",
      "ISC",
      "0BSD",
      "CC0-1.0",
      "Unlicense",
      "MPL-2.0",
      "OFL-1.1",
      "CC-BY-4.0",
      "BlueOak-1.0.0",
    ]) {
      expect(licenceAllowed(identifier)).toBe(true);
    }
  });

  it("accepts a dual licence when one side is allowed", () => {
    expect(licenceAllowed("GPL-2.0-only OR MIT")).toBe(true);
    expect(licenceAllowed("(MIT OR Apache-2.0)")).toBe(true);
    expect(licenceAllowed("MIT AND Apache-2.0")).toBe(true);
  });

  it("rejects copyleft, unknown, and exception clauses", () => {
    expect(licenceAllowed("LGPL-3.0-or-later")).toBe(false);
    expect(licenceAllowed("GPL-2.0-only AND MIT")).toBe(false);
    expect(licenceAllowed("Unknown")).toBe(false);
    expect(licenceAllowed("Apache-2.0 WITH LLVM-exception")).toBe(false);
  });
});
