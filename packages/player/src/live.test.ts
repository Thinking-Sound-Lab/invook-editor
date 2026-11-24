// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom

import { createProjectDocument, type ProjectDocument } from "@invook/schema";
import {
  resolve,
  type AudioSource,
  type ProjectDocument as TimelineDocument,
  type RenderGraph,
  type VisualLayer,
} from "@invook/timeline";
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

function audio(started?: { count: number }): AudioContext {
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
        start() {
          if (started) started.count += 1;
        },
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

  it("keeps picture and soundtrack when a signed URL is refreshed during playback", async () => {
    const loaded: string[] = [];
    const started = { count: 0 };
    const root = document.createElement("div");
    document.body.append(root);
    const restoreMedia = settleMediaElements();
    try {
      const initial = mediaGraph("one");
      const runtime = createRuntime({
        document,
        root,
        graph: initial,
        scenes: {},
        clock: installClock(window),
        mode: "preview",
      });
      const preview = await createPreview({
        runtime,
        graph: initial,
        context: audio(started),
        scheduleFrame: () => 1,
        cancelFrame: () => undefined,
        loadBuffer: async (url) => {
          loaded.push(url);
          return {} as AudioBuffer;
        },
      });
      await preview.seek(48);
      await preview.play();
      const film = root.querySelector("[data-clip-id='film'] video");
      const frames = root.querySelector("[data-clip-id='frames'] video");
      const still = root.querySelector("[data-clip-id='still'] img");
      const title = root.querySelector("[data-clip-id='title']");
      expect(film).toBeInstanceOf(HTMLVideoElement);
      expect(started.count).toBe(1);
      expect(loaded).toHaveLength(1);

      const decision = await preview.replaceGraph(mediaGraph("two"));

      expect(decision.keep).toEqual(["still", "film", "frames", "title"]);
      expect(decision.remount).toEqual([]);
      expect(root.querySelector("[data-clip-id='film'] video")).toBe(film);
      expect(root.querySelector("[data-clip-id='frames'] video")).toBe(frames);
      expect(root.querySelector("[data-clip-id='still'] img")).toBe(still);
      expect(film?.getAttribute("src")).toContain("X-Amz-Signature=one");
      expect(still?.getAttribute("src")).toContain("still.png");
      expect(still?.getAttribute("src")).not.toContain("Signature=two");
      expect(title?.textContent).toBe("After");
      expect(started.count).toBe(1);
      expect(loaded).toHaveLength(1);
      expect(preview.playing).toBe(true);
      expect(preview.measure().frame).toBe(48);

      const replaced = await preview.replaceGraph(mediaGraph("two", "other.mp4", "other.m4a"));
      expect(replaced.remount).toContain("film");
      expect(root.querySelector("[data-clip-id='film'] video")).not.toBe(film);
      expect(started.count).toBe(2);
      expect(loaded).toHaveLength(2);
      expect(loaded[1]).toContain("other.m4a");
      expect(preview.playing).toBe(true);
      expect(preview.measure().frame).toBe(48);
      preview.dispose();
    } finally {
      restoreMedia();
    }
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

function settleMediaElements(): () => void {
  const media = HTMLMediaElement.prototype;
  const previousPlay = media.play;
  const previousTime = Object.getOwnPropertyDescriptor(media, "currentTime");
  const times = new WeakMap<HTMLMediaElement, number>();
  media.play = function play() {
    return Promise.resolve();
  };
  Object.defineProperty(media, "currentTime", {
    configurable: true,
    get() {
      return times.get(this) ?? 0;
    },
    set(value: number) {
      times.set(this, value);
      this.dispatchEvent(new Event("seeked"));
    },
  });
  const previousDecode = HTMLImageElement.prototype.decode;
  HTMLImageElement.prototype.decode = function decode() {
    return Promise.resolve();
  };
  return () => {
    media.play = previousPlay;
    if (previousTime) {
      Object.defineProperty(media, "currentTime", previousTime);
    }
    HTMLImageElement.prototype.decode = previousDecode;
  };
}

function signed(name: string, signature: string): string {
  return `http://127.0.0.1:49152/invook/assets/${name}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Date=20261124T120000Z&X-Amz-Signature=${signature}`;
}

function mediaGraph(signature: string, filmName = "film.mp4", audioName = "bed.m4a"): RenderGraph {
  const rate = { numerator: 24, denominator: 1 };
  const shared = {
    trackId: "picture",
    stacking: 0,
    start: 0,
    duration: 240,
    speed: 1,
    sourceIn: 0,
    opacity: 1,
    box: { x: 0, y: 0, width: 320, height: 180, scale: 1, rotation: 0 },
    enter: none,
    exit: none,
  };
  const layers: VisualLayer[] = [
    {
      ...shared,
      id: "still",
      kind: "image",
      assetId: "still",
      url: signed("still.png", signature),
      hasAlpha: false,
    },
    {
      ...shared,
      id: "film",
      kind: "video",
      assetId: "film",
      url: signed(filmName, signature),
      hasAlpha: false,
      assetFps: rate,
    },
    {
      ...shared,
      id: "frames",
      kind: "sequence",
      assetId: "frames",
      url: signed("frames.mp4", signature),
      hasAlpha: false,
      frameCount: 8,
      assetFps: rate,
      atEnd: "hold",
    },
    {
      ...shared,
      id: "title",
      kind: "text",
      text: signature === "one" ? "Before" : "After",
      fontFamily: "Invook Inter",
      fontSize: 64,
      fill: "#ffffff",
      align: "center",
    },
  ];
  const soundtrack: AudioSource = {
    id: "bed",
    trackId: "sound",
    assetId: "bed",
    url: signed(audioName, signature),
    start: 0,
    duration: 240,
    sourceIn: 0,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    muted: false,
  };
  return {
    projectId: "p",
    revision: signature === "one" ? 1 : 2,
    schemaVersion: 1,
    width: 320,
    height: 180,
    fps: rate,
    background: "#112233",
    duration: 240,
    layers,
    audio: [soundtrack],
    subtitles: [],
    scenes: [],
  };
}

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
