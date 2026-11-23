// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { lintScene, lintSceneFile, sceneUsesWebGL } from "./lint.js";

const clean = [
  { path: "scene.html", content: '<h1 class="title">{{title}}</h1>\n' },
  {
    path: "scene.css",
    content:
      ".title { animation: rise 600ms linear both; }\n@keyframes rise { from { opacity: 0; } }\n",
  },
  {
    path: "scene.js",
    content: `import { defineScene } from "@invook/scene-kit";
export default defineScene({
  duration: 4,
  setup(ctx) { ctx.onFrame(() => {}); },
});
`,
  },
];

describe("lintScene", () => {
  it("accepts a declarative scene with a duration", () => {
    const result = lintScene(clean);
    expect(result.ok).toBe(true);
    expect(result.findings).toEqual([]);
  });

  it("rejects network calls, remote urls and inline scripts", () => {
    const result = lintScene([
      { path: "scene.html", content: '<img src="https://example.com/a.png"><script>1</script>' },
      {
        path: "scene.js",
        content: 'fetch("https://example.com"); new WebSocket("wss://example.com");\n',
      },
    ]);
    expect(result.ok).toBe(false);
    expect(result.findings.map((item) => item.code)).toEqual(
      expect.arrayContaining(["inline-script", "remote-url", "network"]),
    );
  });

  it("flags Math.random, document queries, transitions and a missing duration", () => {
    const result = lintScene([
      { path: "scene.html", content: "<p></p>" },
      { path: "scene.css", content: ".title { transition: opacity 1s; }\n" },
      {
        path: "scene.js",
        content: `import { defineScene } from "@invook/scene-kit";
export default defineScene({
  setup(ctx) {
    Math.random();
    document.querySelector("h1");
    ctx.root.querySelector("h1");
  },
});
`,
      },
    ]);
    expect(result.ok).toBe(true);
    expect(result.findings.map((item) => item.code).sort()).toEqual(
      ["css-transition", "document-query", "math-random", "missing-duration"].sort(),
    );
  });

  it("warns on a heavy blur stack and a heavy shader, and not on the light versions", () => {
    const blur = lintSceneFile(
      "scene.js",
      `for (let index = 0; index < 40; index += 1) {
  node.style.filter = "blur(18px) contrast(1.2)";
}
`,
    );
    expect(blur.map((item) => item.code)).toContain("heavy-filter-stack");
    expect(blur.every((item) => item.severity === "warning")).toBe(true);
    expect(blur.find((item) => item.code === "heavy-filter-stack")?.message).toContain("scene.js");
    expect(blur.find((item) => item.code === "heavy-filter-stack")?.message).toMatch(
      /slowly on CPU and cost more/,
    );

    const lightBlur = lintSceneFile("scene.css", ".card { filter: blur(2px); }\n");
    expect(lightBlur.map((item) => item.code)).not.toContain("heavy-filter-stack");

    const shader = (iterations: number) => `const iterations = ${iterations};
const fragment = \`#version 300 es
  precision highp float;
  out vec4 outColor;
  void main() {
    float v = 0.0;
    for (int i = 0; i < \${iterations}; i++) {
      v += sin(v) * cos(float(i));
    }
    outColor = vec4(v, 0.0, 0.0, 1.0);
  }\`;
`;
    expect(lintSceneFile("scene.js", shader(8)).map((item) => item.code)).not.toContain(
      "heavy-shader",
    );
    expect(lintSceneFile("scene.js", shader(48)).map((item) => item.code)).not.toContain(
      "heavy-shader",
    );
    const heavy = lintSceneFile("scene.js", shader(800));
    expect(heavy.map((item) => item.code)).toContain("heavy-shader");
    expect(heavy.every((item) => item.severity === "warning")).toBe(true);
    expect(heavy.find((item) => item.code === "heavy-shader")?.message).toMatch(
      /scene\.js.*slowly on CPU and cost more.*smaller shader loop/,
    );
    expect(
      lintScene([
        { path: "scene.html", content: "<p></p>" },
        { path: "scene.js", content: shader(800) },
      ]).ok,
    ).toBe(true);
  });

  it("lints one file without requiring scene.html", () => {
    const findings = lintSceneFile("scene.js", 'fetch("https://example.com/a");\n');
    expect(findings.map((item) => item.code)).toEqual(expect.arrayContaining(["network"]));
    expect(findings.some((item) => item.code === "missing-html")).toBe(false);
    expect(sceneUsesWebGL("const gl = canvas.getContext('webgl2');")).toBe(true);
    expect(sceneUsesWebGL("ctx.onFrame(() => {})")).toBe(false);
  });
});
