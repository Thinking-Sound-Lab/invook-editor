// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { projectDocumentSchema } from "@invook/schema";
import { describe, expect, it } from "vitest";
import { planDocumentRender } from "./render-plan.js";

const hash = "a".repeat(64);

describe("planDocumentRender", () => {
  it("cuts a chunk on a clip boundary instead of a fixed 240-frame stride", () => {
    const document = projectDocumentSchema.parse({
      id: "prj_plan",
      schemaVersion: 1,
      revision: 1,
      settings: {
        width: 1920,
        height: 1080,
        fps: { numerator: 30, denominator: 1 },
        background: "#000000",
      },
      tracks: [
        {
          id: "graphics",
          kind: "overlay",
          muted: false,
          hidden: false,
          locked: false,
          clips: [sceneClip("c1", 0, 200), sceneClip("c2", 200, 400)],
        },
      ],
      scenes: [
        {
          id: "scn_1",
          name: "Title",
          duration: 200,
          files: [{ path: "scene.html", hash }],
        },
      ],
      subtitleTracks: [],
    });
    const plan = planDocumentRender(document, [
      { id: "scn_1", content: "const canvas = document.createElement('canvas');" },
    ]);
    expect(plan.chunks[0]).toMatchObject({ frameStart: 0, frameEnd: 200 });
  });
});

function sceneClip(id: string, start: number, duration: number) {
  return {
    id,
    type: "scene" as const,
    sceneId: "scn_1",
    start,
    duration,
    transform: { x: 0, y: 0, scale: 1, rotation: 0 },
    opacity: 1,
    enter: { kind: "none" as const },
    exit: { kind: "none" as const },
    params: {},
  };
}
