// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AssetResolver, ProjectDocument } from "./document.js";
import { TimelineError } from "./errors.js";
import { isActive, opacityAtFrame } from "./index.js";
import { resolve } from "./resolve.js";

const assets: AssetResolver = (id) => {
  if (id === "photo")
    return { id, kind: "image", url: "asset://photo", hasAlpha: true, width: 64, height: 64 };
  if (id === "tone") return { id, kind: "audio", url: "asset://tone" };
  if (id === "film") return { id, kind: "video", url: "asset://film", hasAlpha: false };
  return undefined;
};

function project(overrides: Partial<ProjectDocument> = {}): ProjectDocument {
  return {
    id: "project-1",
    schemaVersion: 1,
    revision: 3,
    settings: {
      width: 320,
      height: 180,
      fps: { numerator: 24, denominator: 1 },
      background: "#111111",
    },
    tracks: [
      {
        id: "pictures",
        kind: "overlay",
        clips: [
          {
            id: "title",
            type: "text",
            text: "Invook",
            start: 0,
            duration: 24,
            enter: { type: "fade", duration: 8 },
            transform: { x: 160, y: 40, width: 200, height: 48 },
          },
        ],
      },
      {
        id: "shapes",
        kind: "overlay",
        clips: [
          {
            id: "card",
            type: "shape",
            shape: "rect",
            fill: "#e24a4a",
            start: 0,
            duration: 12,
            transform: { width: 80, height: 40 },
          },
        ],
      },
      {
        id: "stills",
        kind: "overlay",
        clips: [{ id: "still", type: "image", assetId: "photo", start: 0, duration: 24 }],
      },
      {
        id: "scenes",
        kind: "overlay",
        clips: [
          {
            id: "lower",
            type: "scene",
            sceneId: "lower-third",
            start: 6,
            duration: 18,
            params: { label: "Scene" },
          },
        ],
      },
    ],
    scenes: [
      { id: "lower-third", files: [{ path: "scene.html", contentHash: "abc" }], duration: 24 },
    ],
    ...overrides,
  };
}

describe("resolve", () => {
  it("stacks tracks bottom to top and keeps graphics layers", () => {
    const graph = resolve(project(), assets);
    expect(graph.duration).toBe(24);
    expect(graph.layers.map((layer) => [layer.id, layer.stacking])).toEqual([
      ["title", 0],
      ["card", 1],
      ["still", 2],
      ["lower", 3],
    ]);
    const title = graph.layers[0];
    expect(title?.kind).toBe("text");
    if (title?.kind === "text") {
      expect(opacityAtFrame(0, title.duration, title.opacity, title.enter, title.exit)).toBe(0);
      expect(isActive(6, title.start, title.duration)).toBe(true);
    }
    const scene = graph.layers.find((layer) => layer.id === "lower");
    expect(scene).toMatchObject({
      kind: "scene",
      sceneId: "lower-third",
      params: { label: "Scene" },
    });
    const image = graph.layers.find((layer) => layer.id === "still");
    expect(image).toMatchObject({ kind: "image", url: "asset://photo", hasAlpha: true });
  });

  it("rejects overlapping clips on one track", () => {
    const document = project();
    document.tracks[0]?.clips.push({
      id: "other",
      type: "shape",
      shape: "ellipse",
      start: 10,
      duration: 4,
    });
    expect(() => resolve(document, assets)).toThrow(TimelineError);
  });

  it("allows clips that only touch at a frame boundary", () => {
    const document = project();
    const track = document.tracks[0];
    if (!track) throw new Error("missing track");
    track.clips = [
      { id: "a", type: "shape", shape: "rect", start: 0, duration: 10 },
      { id: "b", type: "shape", shape: "rect", start: 10, duration: 10 },
    ];
    expect(resolve(document, assets).layers.map((layer) => layer.id)).toEqual([
      "a",
      "b",
      "card",
      "still",
      "lower",
    ]);
  });

  it("omits hidden tracks and lists audio without drawing it", () => {
    const document = project();
    document.tracks[2] = {
      ...(document.tracks[2] as NonNullable<(typeof document.tracks)[2]>),
      hidden: true,
    };
    document.tracks[3] = {
      ...(document.tracks[3] as NonNullable<(typeof document.tracks)[3]>),
      hidden: true,
    };
    document.tracks.push({
      id: "sound",
      kind: "audio",
      muted: true,
      clips: [
        {
          id: "bed",
          type: "audio",
          assetId: "tone",
          start: 0,
          duration: 24,
          sourceIn: 0,
          volume: 0.4,
        },
      ],
    });
    const graph = resolve(document, assets);
    expect(graph.layers.map((layer) => layer.id)).toEqual(["title", "card"]);
    expect(graph.audio).toEqual([
      expect.objectContaining({ id: "bed", url: "asset://tone", muted: true, volume: 0.4 }),
    ]);
  });

  it("names a missing asset and a missing scene", () => {
    const document = project();
    document.tracks[2]?.clips.splice(0, 1, {
      id: "still",
      type: "image",
      assetId: "missing",
      start: 0,
      duration: 24,
    });
    document.tracks[3]?.clips.splice(0, 1, {
      id: "lower",
      type: "scene",
      sceneId: "nope",
      start: 0,
      duration: 12,
    });
    expect(() => resolve(document, assets)).toThrow(/missing asset missing/);
  });
});
