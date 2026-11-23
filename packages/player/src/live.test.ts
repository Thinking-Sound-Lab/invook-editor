// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom

import { createProjectDocument, type ProjectDocument } from "@invook/schema";
import { resolve, type ProjectDocument as TimelineDocument } from "@invook/timeline";
import { createRuntime, installClock } from "@invook/runtime";
import { describe, expect, it } from "vitest";
import { PATCH_BATCH_MS, createPatchBatch } from "./batch.js";
import { createPreview } from "./preview.js";
import { createLiveSession } from "./session.js";
import type { DocumentOperation } from "@invook/ops";

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };

function project(): ProjectDocument {
  return createProjectDocument({
    id: "p",
    width: 320,
    height: 180,
    fps: { numerator: 24, denominator: 1 },
    background: "#112233",
  });
}

function withTitle(text: string): ProjectDocument {
  const document = project();
  document.tracks.push({
    id: "titles",
    kind: "overlay",
    muted: false,
    hidden: false,
    locked: false,
    clips: [
      {
        id: "title",
        type: "text",
        name: "Title",
        text,
        fontFamily: "Invook Inter",
        fontSize: 64,
        fill: "#ffffff",
        align: "center",
        start: 0,
        duration: 240,
        opacity: 1,
        enter: none,
        exit: none,
        transform: identity,
      },
    ],
  });
  return document;
}

function audio(): AudioContext {
  const gain = {
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
  };
  return {
    state: "running",
    currentTime: 3,
    destination: {},
    async resume() {},
    createGain() {
      return { gain, connect() {} };
    },
    createBufferSource() {
      return {
        buffer: null,
        playbackRate: { value: 1 },
        connect() {},
        start() {},
        stop() {},
      };
    },
  } as unknown as AudioContext;
}

describe("live preview", () => {
  it("keeps the same clip node and the playhead when a title changes during playback", async () => {
    const initial = withTitle("Before");
    const graph = resolve(initial as unknown as TimelineDocument, () => undefined);
    const root = document.createElement("div");
    document.body.append(root);
    const runtime = createRuntime({
      document,
      root,
      graph,
      scenes: {},
      clock: installClock(window),
      mode: "preview",
    });
    const preview = await createPreview({
      runtime,
      graph,
      context: audio(),
      scheduleFrame: () => 1,
      cancelFrame: () => undefined,
      loadBuffer: async () => {
        throw new Error("This project has no audio");
      },
    });
    await preview.seek(48);
    await preview.play();
    const node = root.querySelector("[data-clip-id='title']");
    expect(node?.textContent).toBe("Before");
    expect(preview.playing).toBe(true);

    const edited = withTitle("After");
    edited.revision = 1;
    const next = resolve(edited as unknown as TimelineDocument, () => undefined);
    const decision = await preview.replaceGraph(next);

    expect(decision.keep).toEqual(["title"]);
    expect(decision.remount).toEqual([]);
    expect(root.querySelector("[data-clip-id='title']")).toBe(node);
    expect(node?.textContent).toBe("After");
    expect(preview.playing).toBe(true);
    expect(preview.measure().frame).toBe(48);
    preview.dispose();
  });

  it("batches patches that arrive within 150ms and applies them in revision order", async () => {
    const seen: number[] = [];
    const clock: { fire: (() => void) | null } = { fire: null };
    const session = createLiveSession({
      document: withTitle("Before"),
      assets: () => undefined,
      schedule(callback, delay) {
        expect(delay).toBe(PATCH_BATCH_MS);
        clock.fire = callback;
        return 1;
      },
      cancel() {
        clock.fire = null;
      },
      applyGraph() {
        seen.push(session.document().revision);
      },
      onDocument() {},
      onActivity(item) {
        seen.push(item.revision);
      },
    });
    const later = {
      type: "updateClip",
      clip: { ...titleClip("After"), start: 0 },
    } as DocumentOperation;
    session.push({ revision: 2, ops: [later], actor: "Claude Code", createdAt: "t" });
    session.push({
      revision: 1,
      ops: [{ type: "updateClip", clip: { ...titleClip("Mid"), start: 0 } } as DocumentOperation],
      actor: "Claude Code",
      createdAt: "t",
    });
    expect(seen).toEqual([]);
    clock.fire?.();
    await session.flush();
    expect(session.document().revision).toBe(2);
    const text = session.document().tracks[0]?.clips[0];
    expect(text && "text" in text ? text.text : "").toBe("After");
  });
});

function titleClip(text: string) {
  return {
    id: "title",
    type: "text" as const,
    text,
    fontFamily: "Invook Inter",
    fontSize: 64,
    fill: "#ffffff",
    align: "center" as const,
    start: 0,
    duration: 240,
    opacity: 1,
    enter: none,
    exit: none,
    transform: identity,
  };
}

describe("createPatchBatch", () => {
  it("waits 150ms and then delivers every patch that arrived", () => {
    const applied: number[][] = [];
    const clock: { fire: (() => void) | null } = { fire: null };
    const batch = createPatchBatch<number>({
      delayMs: PATCH_BATCH_MS,
      schedule(callback, delay) {
        expect(delay).toBe(150);
        clock.fire = callback;
        return 7;
      },
      cancel() {
        clock.fire = null;
      },
      apply(items) {
        applied.push([...items]);
      },
    });
    batch.push(1);
    batch.push(2);
    expect(applied).toEqual([]);
    clock.fire?.();
    expect(applied).toEqual([[1, 2]]);
  });
});
