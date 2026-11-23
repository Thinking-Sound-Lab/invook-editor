// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { COMPOSITION_SANDBOX, compositionSrcdoc } from "./sandbox.js";

describe("composition sandbox", () => {
  it("uses an opaque origin and forbids network calls", () => {
    expect(COMPOSITION_SANDBOX.split(/\s+/)).toEqual(["allow-scripts"]);
    expect(COMPOSITION_SANDBOX).not.toContain("allow-same-origin");
    const html = compositionSrcdoc("function ok(){ return '</script>'; }");
    expect(html).toContain("connect-src 'none'");
    expect(html).toContain("function ok(){ return '<\\/script>'; }");
    expect(html).not.toContain("return '</script>'");
  });
});
