// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AssetResolver, Clip, ProjectDocument, Track } from "./document.js";
import { TimelineError } from "./errors.js";
import { isActive, opacityAtFrame } from "./index.js";
import { resolve } from "./resolve.js";

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };
const media = { sourceIn: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 };
const flags = { muted: false, hidden: false, locked: false };
const hash = "ab".repeat(32);

const assets: AssetResolver = (id) => {
  if (id === "photo") {
    return { id, kind: "image", url: "asset://photo", hasAlpha: true, width: 64, height: 64 };
  }
  if (id === "tone") return { id, kind: "audio", url: "asset://tone" };
  if (id === "film") return { id, kind: "video", url: "asset://film", hasAlpha: false };
  return undefined;
};

function clip(fields: Clip): Clip {
  return fields;
}

function track(id: string, kind: Track["kind"], clips: Clip[], hidden = false): Track {
  return { id, kind, clips, ...flags, hidden };
}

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
      track("pictures", "overlay", [
        clip({
          id: "title",
          type: "text",
          text: "Invook",
          fontFamily: "Invook Inter",
          fontSize: 48,
          fill: "#ffffff",
          align: "center",
          start: 0,
          duration: 24,
          transform: identity,
          opacity: 1,
          enter: { kind: "fade", duration: 8 },
          exit: none,
        }),
      ]),
      track("shapes", "overlay", [
        clip({
          id: "card",
          type: "shape",
          shape: "rect",
          fill: "#e24a4a",
          width: 80,
          height: 40,
          start: 0,
          duration: 12,
          transform: identity,
          opacity: 1,
          enter: none,
          exit: none,
        }),
      ]),
      track("stills", "overlay", [
        clip({
          id: "still",
          type: "image",
          assetId: "photo",
          start: 0,
          duration: 24,
          transform: identity,
          opacity: 1,
          enter: none,
          exit: none,
          ...media,
        }),
      ]),
      track("scenes", "overlay", [
        clip({
          id: "lower",
          type: "scene",
          sceneId: "lower-third",
          params: { label: "Scene" },
          start: 6,
          duration: 18,
          transform: identity,
          opacity: 1,
          enter: none,
          exit: none,
        }),
      ]),
    ],
    scenes: [
      {
        id: "lower-third",
        name: "Lower third",
        files: [{ path: "scene.html", hash }],
        duration: 24,
      },
    ],
    subtitleTracks: [],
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
      expect(title.box).toMatchObject({ width: 320, height: 48 * 1.2 });
    }
    const scene = graph.layers.find((layer) => layer.id === "lower");
    expect(scene).toMatchObject({
      kind: "scene",
      sceneId: "lower-third",
      params: { label: "Scene" },
    });
    const image = graph.layers.find((layer) => layer.id === "still");
    expect(image).toMatchObject({
      kind: "image",
      url: "asset://photo",
      hasAlpha: true,
      assetId: "photo",
    });
    expect(graph.scenes).toEqual([{ id: "lower-third", files: [{ path: "scene.html", hash }] }]);
  });

  it("rejects overlapping clips on one track", () => {
    const document = project();
    document.tracks[0]?.clips.push(
      clip({
        id: "other",
        type: "shape",
        shape: "ellipse",
        fill: "#ffffff",
        width: 10,
        height: 10,
        start: 10,
        duration: 4,
        transform: identity,
        opacity: 1,
        enter: none,
        exit: none,
      }),
    );
    expect(() => resolve(document, assets)).toThrow(TimelineError);
  });

  it("allows clips that only touch at a frame boundary", () => {
    const document = project();
    const pictures = document.tracks[0];
    if (!pictures) throw new Error("missing track");
    const shape = {
      type: "shape" as const,
      shape: "rect" as const,
      fill: "#ffffff",
      width: 10,
      height: 10,
      transform: identity,
      opacity: 1,
      enter: none,
      exit: none,
    };
    pictures.clips = [
      clip({ id: "a", start: 0, duration: 10, ...shape }),
      clip({ id: "b", start: 10, duration: 10, ...shape }),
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
    const stills = document.tracks[2];
    const scenes = document.tracks[3];
    if (!stills || !scenes) throw new Error("missing track");
    stills.hidden = true;
    scenes.hidden = true;
    const sound = track("sound", "audio", [
      clip({
        id: "bed",
        type: "audio",
        assetId: "tone",
        start: 0,
        duration: 24,
        transform: identity,
        opacity: 1,
        enter: none,
        exit: none,
        ...media,
        volume: 0.4,
      }),
    ]);
    sound.muted = true;
    document.tracks.push(sound);
    const graph = resolve(document, assets);
    expect(graph.layers.map((layer) => layer.id)).toEqual(["title", "card"]);
    expect(graph.audio).toEqual([
      expect.objectContaining({ id: "bed", url: "asset://tone", muted: true, volume: 0.4 }),
    ]);
  });

  it("names a missing asset and a missing scene", () => {
    const document = project();
    const stills = document.tracks[2];
    const scenes = document.tracks[3];
    if (!stills || !scenes) throw new Error("missing track");
    stills.clips = [
      clip({
        id: "still",
        type: "image",
        assetId: "missing",
        start: 0,
        duration: 24,
        transform: identity,
        opacity: 1,
        enter: none,
        exit: none,
        ...media,
      }),
    ];
    scenes.clips = [
      clip({
        id: "lower",
        type: "scene",
        sceneId: "nope",
        params: {},
        start: 0,
        duration: 12,
        transform: identity,
        opacity: 1,
        enter: none,
        exit: none,
      }),
    ];
    expect(() => resolve(document, assets)).toThrow(/missing asset missing/);
  });
});
