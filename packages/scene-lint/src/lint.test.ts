// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { lintScene } from "./lint.js";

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
});
