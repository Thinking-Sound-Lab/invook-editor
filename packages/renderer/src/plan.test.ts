// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  resolve,
  sceneContentKey,
  type AssetResolver,
  type ProjectDocument,
} from "@invook/timeline";
import { describe, expect, it } from "vitest";
import { framesInChunk, planRender } from "./plan.js";

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };
const media = { sourceIn: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 };
const flags = { muted: false, hidden: false, locked: false };
const hash = "ab".repeat(32);

const assets: AssetResolver = (id) => {
  if (id === "film") {
    return { id, kind: "video", url: "asset://film", width: 320, height: 180, hasAlpha: false };
  }
  if (id === "frames") {
    return {
      id,
      kind: "sequence",
      url: "asset://frames",
      width: 320,
      height: 180,
      fps: { numerator: 24, denominator: 1 },
      frameCount: 10,
      hasAlpha: false,
    };
  }
  return undefined;
};

function document(): ProjectDocument {
  return {
    id: "plan",
    schemaVersion: 1,
    revision: 1,
    settings: {
      width: 320,
      height: 180,
      fps: { numerator: 24, denominator: 1 },
      background: "#000000",
    },
    tracks: [
      {
        id: "picture",
        kind: "video",
        ...flags,
        clips: [
          {
            id: "film",
            type: "video",
            assetId: "film",
            start: 0,
            duration: 500,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
            ...media,
            sourceIn: 12,
            speed: 2,
          },
        ],
      },
      {
        id: "title-track",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "title",
            type: "text",
            text: "Hello",
            fontFamily: "Invook Inter",
            fontSize: 32,
            fill: "#ffffff",
            align: "center",
            start: 100,
            duration: 50,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
          },
        ],
      },
      {
        id: "code",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "gl",
            type: "scene",
            sceneId: "globe",
            params: {},
            start: 400,
            duration: 100,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
          },
        ],
      },
    ],
    scenes: [{ id: "globe", name: "Globe", duration: 100, files: [{ path: "scene.js", hash }] }],
    subtitleTracks: [],
  };
}

describe("planRender", () => {
  it("keeps chunks near 240 frames and cuts on a clip boundary", () => {
    const plan = planRender(resolve(document(), assets));
    expect(plan.hasAudio).toBe(false);
    expect(plan.chunks.map((chunk) => [chunk.frameStart, chunk.frameEnd])).toEqual([
      [0, 150],
      [150, 400],
      [400, 500],
    ]);
    expect(plan.chunks[0]?.fonts).toEqual(["Invook Inter"]);
    expect(plan.chunks[0]?.videoFrames).toEqual([
      expect.objectContaining({ assetId: "film", sourceStart: 12, sourceEnd: 312, kind: "video" }),
    ]);
    expect(plan.chunks[0]?.sceneFiles).toEqual([]);
    expect(plan.chunks[2]?.sceneFiles).toEqual([{ sceneId: "globe", path: "scene.js", hash }]);
    expect(sceneContentKey(hash)).toBe(`scenes/${hash}`);
    expect(framesInChunk(plan.chunks[2] ?? { frameStart: 0, frameEnd: 0 })).toHaveLength(100);
  });

  it("uses 240-frame chunks when nothing ends inside the window", () => {
    const source = document();
    source.tracks = [
      {
        id: "picture",
        kind: "video",
        ...flags,
        clips: [
          {
            id: "film",
            type: "video",
            assetId: "film",
            start: 0,
            duration: 700,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
            ...media,
          },
        ],
      },
    ];
    const plan = planRender(resolve(source, assets));
    expect(plan.chunks.map((chunk) => [chunk.frameStart, chunk.frameEnd])).toEqual([
      [0, 240],
      [240, 480],
      [480, 700],
    ]);
  });

  it("shortens the chunk that overlaps a WebGL scene", () => {
    const plan = planRender(resolve(document(), assets), { webglSceneIds: ["globe"] });
    const heavy = plan.chunks.find((chunk) => chunk.frameStart >= 400);
    expect(heavy).toMatchObject({ frameStart: 400, frameEnd: 500 });
    const before = plan.chunks.filter((chunk) => chunk.frameEnd <= 400);
    expect(before.at(-1)?.frameEnd).toBe(400);
    expect(before.every((chunk) => chunk.frameEnd - chunk.frameStart <= 300)).toBe(true);
  });
});
