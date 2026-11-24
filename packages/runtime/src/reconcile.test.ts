// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RenderGraph, SequenceEnd, VisualLayer } from "@invook/timeline";
import { describe, expect, it } from "vitest";
import { assetIdentity, reconcileByClipId } from "./reconcile.js";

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

function signed(port: number, name: string, signature: string): string {
  return `http://127.0.0.1:${port}/invook/assets/${name}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=${signature}`;
}

function still(id: string, url: string): VisualLayer {
  return {
    id,
    kind: "image",
    trackId: "t",
    stacking: 0,
    start: 0,
    duration: 24,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box,
    enter: none,
    exit: none,
    assetId: id,
    url,
    hasAlpha: false,
  };
}

function film(id: string, url: string): VisualLayer {
  return {
    id,
    kind: "video",
    trackId: "t",
    stacking: 0,
    start: 0,
    duration: 24,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box,
    enter: none,
    exit: none,
    assetId: id,
    url,
    hasAlpha: false,
    assetFps: { numerator: 24, denominator: 1 },
  };
}

function frames(id: string, url: string, atEnd: SequenceEnd): VisualLayer {
  return {
    id,
    kind: "sequence",
    trackId: "t",
    stacking: 0,
    start: 0,
    duration: 24,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box,
    enter: none,
    exit: none,
    assetId: id,
    url,
    hasAlpha: false,
    frameCount: 8,
    assetFps: { numerator: 24, denominator: 1 },
    atEnd,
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

  it("keeps a picture when a signed URL is refreshed and remounts when the object changes", () => {
    const previous = graph([
      still("still", signed(9100, "still.png", "aaa")),
      film("film", signed(9100, "film.mp4", "aaa")),
      frames("frames", signed(9100, "frames.mp4", "aaa"), "hold"),
      text("title", "Before"),
    ]);
    const resigned = graph([
      still("still", signed(9100, "still.png", "bbb")),
      film("film", signed(9100, "film.mp4", "bbb")),
      frames("frames", signed(9100, "frames.mp4", "bbb"), "hold"),
      text("title", "After"),
    ]);
    const plan = reconcileByClipId(previous, resigned);
    expect(plan.keep).toEqual(["still", "film", "frames", "title"]);
    expect(plan.remount).toEqual([]);

    const replaced = graph([film("film", signed(9100, "other.mp4", "aaa"))]);
    expect(
      reconcileByClipId(graph([film("film", signed(9100, "film.mp4", "aaa"))]), replaced).remount,
    ).toEqual(["film"]);
    expect(
      reconcileByClipId(
        graph([frames("frames", signed(9000, "frames.mp4", "aaa"), "hold")]),
        graph([frames("frames", signed(9000, "frames.mp4", "bbb"), "loop")]),
      ).remount,
    ).toEqual(["frames"]);
  });

  it("reads the asset from the URL and ignores the signature query", () => {
    const first = signed(49152, "proxy.mp4", "one");
    const second = signed(49152, "proxy.mp4", "two");
    expect(assetIdentity(first)).toBe(assetIdentity(second));
    expect(assetIdentity(first)).toBe("http://127.0.0.1:49152/invook/assets/proxy.mp4");
    expect(assetIdentity("memory://get/assets%2Ffilm")).toBe("memory://get/assets%2Ffilm");
    expect(assetIdentity(`${signed(9100, "a.mp4", "one")}#t=1`)).toBe(
      assetIdentity(signed(9100, "a.mp4", "two")),
    );
  });

  it("adds and removes by clip id", () => {
    const previous = graph([text("title", "Before")]);
    const next = graph([text("other", "After")]);
    const plan = reconcileByClipId(previous, next);
    expect(plan.add).toEqual(["other"]);
    expect(plan.remove).toEqual(["title"]);
  });
});
