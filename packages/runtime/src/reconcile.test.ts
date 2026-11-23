// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RenderGraph, VisualLayer } from "@invook/timeline";
import { describe, expect, it } from "vitest";
import { reconcileByClipId } from "./reconcile.js";

const box = { x: 0, y: 0, width: 10, height: 10, scale: 1, rotation: 0 };
const none = { kind: "none" as const };

function text(id: string, value: string, x = 0): VisualLayer {
  return {
    id,
    kind: "text",
    trackId: "t",
    stacking: 0,
    start: 0,
    duration: 24,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box: { ...box, x },
    enter: none,
    exit: none,
    text: value,
    fontFamily: "Invook Inter",
    fontSize: 24,
    fill: "#ffffff",
    align: "center",
  };
}

function scene(id: string, params: Record<string, string>): VisualLayer {
  return {
    id,
    kind: "scene",
    trackId: "t",
    stacking: 1,
    start: 0,
    duration: 24,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box,
    enter: none,
    exit: none,
    sceneId: "badge",
    params,
  };
}

function graph(layers: VisualLayer[], hash = "a"): RenderGraph {
  return {
    projectId: "p",
    revision: 1,
    schemaVersion: 1,
    width: 100,
    height: 100,
    fps: { numerator: 24, denominator: 1 },
    background: "#000000",
    duration: 24,
    layers,
    audio: [],
    subtitles: [],
    scenes: [{ id: "badge", files: [{ path: "scene.html", hash }] }],
  };
}

describe("reconcileByClipId", () => {
  it("keeps a moved or restyled clip and remounts a scene whose files or parameters changed", () => {
    const previous = graph([text("title", "Before"), scene("badge", { label: "Cut" })]);
    const next = graph([text("title", "After", 40), scene("badge", { label: "Cut" })], "b");
    const plan = reconcileByClipId(previous, next);
    expect(plan.keep).toEqual(["title"]);
    expect(plan.remount).toEqual(["badge"]);
    expect(plan.add).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  it("keeps a scene when only the timeline around it changed", () => {
    const previous = graph([scene("badge", { label: "Cut" })]);
    const moved = graph([
      {
        ...scene("badge", { label: "Cut" }),
        start: 12,
        box: { ...box, x: 8 },
      },
    ]);
    expect(reconcileByClipId(previous, moved).keep).toEqual(["badge"]);
    expect(reconcileByClipId(previous, moved).remount).toEqual([]);
  });

  it("adds and removes by clip id", () => {
    const previous = graph([text("title", "Before")]);
    const next = graph([text("other", "After")]);
    const plan = reconcileByClipId(previous, next);
    expect(plan.add).toEqual(["other"]);
    expect(plan.remove).toEqual(["title"]);
  });
});
