// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  createProjectDocument,
  defaultEnter,
  defaultExit,
  defaultSubtitleStyle,
  defaultTransform,
  type Clip,
  type Track,
} from "@invook/schema";
import { describe, expect, it } from "vitest";
import { applyOperations } from "./apply.js";

const hash = "a".repeat(64);

function track(partial: Pick<Track, "id" | "kind">): Track {
  return { ...partial, muted: false, hidden: false, locked: false, clips: [] };
}

function sceneClip(id: string, sceneId: string, start: number, duration: number): Clip {
  return {
    type: "scene",
    id,
    start,
    duration,
    transform: defaultTransform,
    opacity: 1,
    enter: defaultEnter,
    exit: defaultExit,
    sceneId,
    params: {},
  };
}

describe("applyOperations", () => {
  it("applies a batch atomically and stores inverses that undo it", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const created = applyOperations(document, [
      { type: "addTrack", track: track({ id: "trk_1", kind: "overlay" }) },
      {
        type: "writeSceneFile",
        sceneId: "scn_1",
        name: "Title",
        path: "scene.html",
        hash,
        duration: 900,
      },
      { type: "addClip", trackId: "trk_1", clip: sceneClip("clp_1", "scn_1", 0, 900) },
    ]);
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.document.revision).toBe(1);
    expect(created.document.tracks[0]?.clips).toHaveLength(1);
    const undone = applyOperations(created.document, created.inverses);
    expect(undone.ok).toBe(true);
    if (!undone.ok) {
      return;
    }
    expect(undone.document.tracks).toEqual([]);
    expect(undone.document.scenes).toEqual([]);
    expect(undone.document.revision).toBe(2);
  });

  it("rejects an overlapping clip and leaves the document unchanged for the caller", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const first = applyOperations(document, [
      { type: "addTrack", track: track({ id: "trk_1", kind: "overlay" }) },
      {
        type: "writeSceneFile",
        sceneId: "scn_1",
        name: "Title",
        path: "scene.html",
        hash,
        duration: 30,
      },
      { type: "addClip", trackId: "trk_1", clip: sceneClip("clp_1", "scn_1", 0, 30) },
    ]);
    if (!first.ok) {
      throw new Error(first.message);
    }
    const overlap = applyOperations(first.document, [
      { type: "addClip", trackId: "trk_1", clip: sceneClip("clp_2", "scn_1", 10, 10) },
    ]);
    expect(overlap).toMatchObject({ ok: false, code: "E_VALIDATION", index: 0 });
  });

  it("fails the whole batch when a later operation conflicts", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const outcome = applyOperations(document, [
      { type: "addTrack", track: track({ id: "trk_1", kind: "overlay" }) },
      { type: "removeClip", clipId: "missing" },
    ]);
    expect(outcome).toMatchObject({ ok: false, code: "E_CONFLICT", index: 1 });
  });

  it("splits a clip inside its span and ripples a deletion closed", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const text: Clip = {
      type: "text",
      id: "clp_1",
      start: 0,
      duration: 100,
      transform: defaultTransform,
      opacity: 1,
      enter: defaultEnter,
      exit: defaultExit,
      text: "Hello",
      fontFamily: "sans-serif",
      fontSize: 72,
      fill: "#ffffff",
      align: "center",
    };
    const follower: Clip = { ...text, id: "clp_2", start: 100, text: "Next" };
    const built = applyOperations(document, [
      { type: "addTrack", track: track({ id: "trk_1", kind: "overlay" }) },
      { type: "addClip", trackId: "trk_1", clip: text },
      { type: "addClip", trackId: "trk_1", clip: follower },
      { type: "splitClip", clipId: "clp_1", at: 40, newClipId: "clp_1b" },
    ]);
    if (!built.ok) {
      throw new Error(built.message);
    }
    const clips = built.document.tracks[0]?.clips ?? [];
    expect(clips.map((clip) => [clip.id, clip.start, clip.duration])).toEqual([
      ["clp_1", 0, 40],
      ["clp_1b", 40, 60],
      ["clp_2", 100, 100],
    ]);
    const ripped = applyOperations(built.document, [{ type: "rippleDelete", clipId: "clp_1" }]);
    if (!ripped.ok) {
      throw new Error(ripped.message);
    }
    expect(ripped.document.tracks[0]?.clips.map((clip) => [clip.id, clip.start])).toEqual([
      ["clp_1b", 0],
      ["clp_2", 60],
    ]);
  });

  it("rejects a scene clip that points at a missing scene", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const outcome = applyOperations(document, [
      { type: "addTrack", track: track({ id: "trk_1", kind: "overlay" }) },
      { type: "addClip", trackId: "trk_1", clip: sceneClip("clp_1", "missing", 0, 10) },
    ]);
    expect(outcome).toMatchObject({ ok: false, code: "E_CONFLICT" });
  });

  it("replaces subtitle cues and keeps the style change reversible", () => {
    const document = createProjectDocument({ id: "prj_1" });
    const written = applyOperations(document, [
      {
        type: "setSubtitleCues",
        track: {
          id: "sub_1",
          cues: [{ id: "cue_1", start: 0, end: 30, text: "Hello" }],
          style: defaultSubtitleStyle,
          burnIn: true,
        },
      },
    ]);
    if (!written.ok) {
      throw new Error(written.message);
    }
    const styled = applyOperations(written.document, [
      {
        type: "setSubtitleStyle",
        trackId: "sub_1",
        style: { ...defaultSubtitleStyle, color: "#ff0000" },
      },
    ]);
    if (!styled.ok) {
      throw new Error(styled.message);
    }
    expect(styled.document.subtitleTracks[0]?.style.color).toBe("#ff0000");
    const undone = applyOperations(styled.document, styled.inverses);
    if (!undone.ok) {
      throw new Error(undone.message);
    }
    expect(undone.document.subtitleTracks[0]?.style.color).toBe("#ffffff");
  });
});
