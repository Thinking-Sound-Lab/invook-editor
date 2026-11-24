// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { composition } from "./composition.js";

describe("@invook/web", () => {
  it("composes the shared UI and the SDK", () => {
    expect(composition).toEqual({
      shell: "web",
      dependsOn: ["@invook/ui", "@invook/sdk", "@invook/player"],
    });
  });
});
