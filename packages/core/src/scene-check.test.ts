// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { lintSceneFile } from "./scene-check.js";

describe("scene weight warnings", () => {
  it("warns on a large filter stack and a long shader loop", () => {
    const stacked = lintSceneFile(
      "scene.css",
      Array.from({ length: 40 }, () => "filter: blur(18px);").join("\n"),
    );
    expect(stacked.some((finding) => finding.message.includes("filter stack"))).toBe(true);
    const light = lintSceneFile("scene.css", "filter: blur(2px);");
    expect(light.some((finding) => finding.message.includes("filter stack"))).toBe(false);
    const heavy = lintSceneFile(
      "scene.js",
      "for (let i = 0; i < 800; i += 1) { x = Math.sin(x); }",
    );
    expect(heavy.some((finding) => finding.message.includes("shader loop"))).toBe(true);
    const modest = lintSceneFile(
      "scene.js",
      "for (let i = 0; i < 48; i += 1) { x = Math.sin(x); }",
    );
    expect(modest.some((finding) => finding.message.includes("shader loop"))).toBe(false);
  });
});
