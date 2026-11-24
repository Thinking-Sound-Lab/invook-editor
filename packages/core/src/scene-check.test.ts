// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { lintSceneFile } from "./scene-check.js";

describe("scene lint boundary", () => {
  it("keeps path confinement and maps scene-lint findings onto path", () => {
    const escaped = lintSceneFile("../scene.html", "<main></main>");
    expect(escaped.some((finding) => finding.path === "../scene.html")).toBe(true);
    const stacked = lintSceneFile(
      "scene.css",
      Array.from({ length: 40 }, () => "filter: blur(18px);").join("\n"),
    );
    const warning = stacked.find((finding) => finding.message.includes("blurred layers"));
    expect(warning?.path).toBe("scene.css");
    expect(warning?.severity).toBe("warning");
    const light = lintSceneFile("scene.css", "filter: blur(2px);");
    expect(light.some((finding) => finding.message.includes("blurred layers"))).toBe(false);
  });
});
