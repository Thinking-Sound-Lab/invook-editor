// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import rules from "./dependency-rules.cjs";

describe("@invook/config", () => {
  it("forbids adapters outside apps and forbids adapter-to-adapter imports", () => {
    const names = rules.forbidden.map((rule: { name: string }) => rule.name);
    expect(names).toContain("only-apps-depend-on-adapters");
    expect(names).toContain("adapter-not-to-other-adapter");
    expect(names).toContain("core-not-to-adapter");
    expect(names).toContain("domain-not-to-cloud-sdk");
    expect(names).toContain("temporal-sdk-only-in-workflow-adapter");
  });
});
