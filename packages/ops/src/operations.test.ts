// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  createProjectDocument,
  defaultEnter,
  defaultExit,
  defaultSubtitleStyle,
  defaultTransform,
  type Clip,
  type ProjectDocument,
  type Track,
} from "@invook/schema";
import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.js";
import type { DocumentOperation } from "./operations.js";

const hash = "ab".repeat(32);

function emptyTrack(id: string, kind: Track["kind"]): Track {
  return { id, kind, muted: false, hidden: false, locked: false, clips: [] };
}

function visual(id: string, start: number, duration: number) {
  return {
    id,
    start,
    duration,
    transform: defaultTransform,
    opacity: 1,
    enter: defaultEnter,
    exit: defaultExit,
  };
}

const clips: Record<string, Clip> = {
  shape: {
    ...visual("shape", 0, 10),
    type: "shape",
    shape: "rect",
    fill: "#fff",
    width: 100,
    height: 40,
  },
  text: {
    ...visual("text", 10, 10),
    type: "text",
    text: "Hello",
    fontFamily: "sans-serif",
    fontSize: 48,
    fill: "#fff",
    align: "center",
  },
  video: {
    ...visual("video", 20, 10),
    type: "video",
    assetId: "ast_v",
    sourceIn: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  },
  image: {
    ...visual("image", 30, 10),
    type: "image",
    assetId: "ast_i",
    sourceIn: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  },
  sequence: {
    ...visual("sequence", 40, 10),
    type: "sequence",
    assetId: "ast_s",
    sourceIn: 0,
    speed: 1,
    atEnd: "hold",
  },
  scene: { ...visual("scene", 50, 10), type: "scene", sceneId: "scn_1", params: {} },
  audio: {
    ...visual("audio", 0, 30),
    type: "audio",
    assetId: "ast_a",
    sourceIn: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  },
};

function take(key: string): Clip {
  const value = clips[key];
  if (!value) {
    throw new Error(key);
  }
  return value;
}

function apply(document: ProjectDocument, operations: readonly DocumentOperation[]) {
  const outcome = applyOperations(document, operations);
  expect(outcome.ok, outcome.ok ? "" : outcome.message).toBe(true);
  if (!outcome.ok) {
    throw new Error(outcome.message);
  }
  return outcome;
}

describe("each document operation", () => {
  it("applies every operation and undoes the batch with the stored inverses", () => {
    let document = createProjectDocument({ id: "prj_ops" });
    const steps: DocumentOperation[] = [
      { type: "addTrack", track: emptyTrack("video", "video") },
      { type: "addTrack", track: emptyTrack("audio", "audio") },
      { type: "addClip", trackId: "video", clip: take("shape") },
      { type: "addClip", trackId: "video", clip: take("text") },
      { type: "addClip", trackId: "video", clip: take("video") },
      { type: "addClip", trackId: "video", clip: take("image") },
      { type: "addClip", trackId: "video", clip: take("sequence") },
      {
        type: "writeSceneFile",
        sceneId: "scn_1",
        name: "Title",
        path: "scene.html",
        hash,
        duration: 30,
      },
      { type: "addClip", trackId: "video", clip: take("scene") },
      { type: "addClip", trackId: "audio", clip: take("audio") },
      { type: "updateClip", clip: { ...take("text"), text: "Updated" } as Clip },
      { type: "moveClip", clipId: "shape", toTrackId: "video", start: 70 },
      { type: "splitClip", clipId: "video", at: 25, newClipId: "video_b" },
      { type: "trimClip", clipId: "image", start: 30, duration: 8, sourceIn: 1 },
      { type: "rippleDelete", clipId: "sequence" },
      { type: "removeClip", clipId: "video_b" },
      {
        type: "setSettings",
        settings: {
          width: 1280,
          height: 720,
          fps: { numerator: 24, denominator: 1 },
          background: "#111",
        },
      },
      {
        type: "setSubtitleCues",
        track: {
          id: "subs",
          cues: [{ id: "cue_1", start: 0, end: 10, text: "Hi" }],
          style: defaultSubtitleStyle,
          burnIn: false,
        },
      },
      {
        type: "setSubtitleStyle",
        trackId: "subs",
        style: { ...defaultSubtitleStyle, fontSize: 32 },
      },
      { type: "removeSubtitleTrack", trackId: "subs" },
      {
        type: "writeSceneFile",
        sceneId: "scn_1",
        name: "Title",
        path: "extra.html",
        hash,
        duration: 30,
      },
      { type: "removeSceneFile", sceneId: "scn_1", path: "extra.html" },
      { type: "removeClip", clipId: "scene" },
      { type: "removeScene", sceneId: "scn_1" },
    ];
    const applied = apply(document, steps);
    expect(applied.document.revision).toBe(1);
    expect(applied.results.map((result) => result.type)).toEqual(steps.map((step) => step.type));
    expect(applied.document.settings.width).toBe(1280);
    expect(applied.document.scenes).toEqual([]);
    const undone = apply(applied.document, applied.inverses);
    document = createProjectDocument({ id: "prj_ops" });
    expect(undone.document.tracks).toEqual(document.tracks);
    expect(undone.document.scenes).toEqual(document.scenes);
    expect(undone.document.subtitleTracks).toEqual([]);
  });

  it("rejects invalid input without changing the document", () => {
    const document = apply(createProjectDocument({ id: "prj_bad" }), [
      { type: "addTrack", track: emptyTrack("video", "video") },
      { type: "addClip", trackId: "video", clip: take("shape") },
    ]).document;
    const cases: DocumentOperation[] = [
      { type: "addTrack", track: { ...emptyTrack("video", "video") } },
      { type: "addTrack", track: { ...emptyTrack("more", "video"), clips: [take("text")] } },
      { type: "addClip", trackId: "missing", clip: take("text") },
      {
        type: "addClip",
        trackId: "video",
        clip: { ...take("shape"), id: "overlap", start: 0 } as Clip,
      },
      { type: "addClip", trackId: "video", clip: take("audio") },
      { type: "addClip", trackId: "video", clip: { ...take("scene"), id: "scene_2" } as Clip },
      { type: "updateClip", clip: { ...take("shape"), duration: 0 } as Clip },
      { type: "removeTrack", trackId: "video" },
      { type: "splitClip", clipId: "shape", at: 0, newClipId: "nope" },
    ];
    for (const operation of cases) {
      const outcome = applyOperations(document, [operation]);
      expect(outcome.ok, operation.type).toBe(false);
      if (!outcome.ok) {
        expect(["E_VALIDATION", "E_CONFLICT"]).toContain(outcome.code);
      }
    }
    expect(() =>
      applyOperations(document, [
        {
          type: "writeSceneFile",
          sceneId: "scn_x",
          name: "X",
          path: "scene.html",
          hash: "not-a-hash",
          duration: 10,
        },
      ]),
    ).toThrow();
    const locked = applyOperations(document, [
      { type: "addTrack", track: { ...emptyTrack("locked", "overlay"), locked: true } },
      {
        type: "addClip",
        trackId: "locked",
        clip: { ...take("text"), id: "on_locked", start: 0 } as Clip,
      },
    ]);
    expect(locked.ok).toBe(false);
  });

  it("rolls a batch back when a later operation is invalid", () => {
    const document = createProjectDocument({ id: "prj_batch" });
    const outcome = applyOperations(document, [
      { type: "addTrack", track: emptyTrack("video", "video") },
      { type: "addClip", trackId: "missing", clip: take("shape") },
    ]);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.index).toBe(1);
    }
  });

  it("can validate a scratch batch without bumping the revision", () => {
    const document = createProjectDocument({ id: "prj_scratch" });
    const outcome = applyOperations(
      document,
      [{ type: "addTrack", track: emptyTrack("video", "video") }],
      { bumpRevision: false },
    );
    expect(outcome.ok && outcome.document.revision).toBe(0);
  });
});
