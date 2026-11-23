// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom

import { defineScene } from "@invook/scene-kit";
import { resolve, type ProjectDocument } from "@invook/timeline";
import { describe, expect, it } from "vitest";
import { installClock } from "./clock.js";
import { createRuntime } from "./stage.js";

const documentModel: ProjectDocument = {
  id: "p",
  schemaVersion: 1,
  revision: 1,
  settings: {
    width: 200,
    height: 100,
    fps: { numerator: 24, denominator: 1 },
    background: "#101010",
  },
  tracks: [
    {
      id: "type",
      kind: "overlay",
      clips: [
        {
          id: "title",
          type: "text",
          text: "Invook",
          start: 0,
          duration: 12,
          opacity: 1,
          enter: { type: "fade", duration: 6 },
          transform: { x: 100, y: 20, width: 120, height: 30 },
        },
      ],
    },
    {
      id: "scenes",
      kind: "overlay",
      clips: [
        {
          id: "badge",
          type: "scene",
          sceneId: "badge",
          start: 0,
          duration: 12,
          params: { label: "Cut" },
          transform: { x: 40, y: 70, width: 80, height: 24 },
        },
      ],
    },
  ],
  scenes: [{ id: "badge", files: [{ path: "scene.html", contentHash: "h" }], duration: 12 }],
};

describe("createRuntime", () => {
  it("seeks text opacity and a scene callback from the frame number", async () => {
    const graph = resolve(documentModel, () => undefined);
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const clock = installClock(window);
    const seen: number[] = [];
    const runtime = createRuntime({
      document: window.document,
      root,
      graph,
      clock,
      scenes: {
        badge: {
          html: "<p>{{label}}</p>",
          css: "",
          module: defineScene({
            duration: 0.5,
            params: { label: { type: "string", default: "" } },
            setup(ctx) {
              ctx.onFrame((time) => {
                seen.push(time);
                const node = ctx.root.querySelector("p");
                if (node) node.textContent = `${ctx.params["label"]}:${time.toFixed(3)}`;
              });
            },
          }),
        },
      },
    });
    await runtime.seek(0);
    const title = root.querySelector<HTMLElement>("[data-clip-id='title']");
    expect(title?.textContent).toBe("Invook");
    expect(title?.style.opacity).toBe("0");
    expect(root.querySelector("[data-clip-id='badge']")?.shadowRoot?.textContent).toContain(
      "Cut:0.000",
    );
    await runtime.seek(6);
    expect(title?.style.opacity).toBe("1");
    expect(seen).toEqual([0, 0.25]);
    await runtime.seek(0);
    expect(seen).toEqual([0, 0.25, 0]);
    runtime.dispose();
  });
});
