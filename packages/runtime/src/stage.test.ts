// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

// @vitest-environment happy-dom

import { defineScene } from "@invook/scene-kit";
import { resolve, type ProjectDocument } from "@invook/timeline";
import { describe, expect, it } from "vitest";
import { installClock } from "./clock.js";
import { createRuntime } from "./stage.js";

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };
const flags = { muted: false, hidden: false, locked: false };

const documentModel: ProjectDocument = {
  id: "p",
  schemaVersion: 1,
  revision: 1,
  settings: {
    width: 200,
    height: 100,
    fps: { numerator: 24, denominator: 1 },
    background: "#101010",
  },
  tracks: [
    {
      id: "type",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "title",
          type: "text",
          text: "Invook",
          fontFamily: "Invook Inter",
          fontSize: 24,
          fill: "#ffffff",
          align: "center",
          start: 0,
          duration: 12,
          opacity: 1,
          enter: { kind: "fade", duration: 6 },
          exit: none,
          transform: identity,
        },
      ],
    },
    {
      id: "scenes",
      kind: "overlay",
      ...flags,
      clips: [
        {
          id: "badge",
          type: "scene",
          sceneId: "badge",
          start: 0,
          duration: 12,
          params: { label: "Cut" },
          transform: identity,
          opacity: 1,
          enter: none,
          exit: none,
        },
      ],
    },
  ],
  scenes: [
    {
      id: "badge",
      name: "Badge",
      files: [{ path: "scene.html", hash: "ab".repeat(32) }],
      duration: 12,
    },
  ],
  subtitleTracks: [],
};

describe("createRuntime", () => {
  it("seeks text opacity and a scene callback from the frame number", async () => {
    const graph = resolve(documentModel, () => undefined);
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const clock = installClock(window);
    const seen: number[] = [];
    const runtime = createRuntime({
      document: window.document,
      root,
      graph,
      clock,
      scenes: {
        badge: {
          html: "<p>{{label}}</p>",
          css: "",
          module: defineScene({
            duration: 0.5,
            params: { label: { type: "string", default: "" } },
            setup(ctx) {
              ctx.onFrame((time) => {
                seen.push(time);
                const node = ctx.root.querySelector("p");
                if (node) node.textContent = `${ctx.params["label"]}:${time.toFixed(3)}`;
              });
            },
          }),
        },
      },
    });
    await runtime.seek(0);
    const title = root.querySelector<HTMLElement>("[data-clip-id='title']");
    expect(title?.textContent).toBe("Invook");
    expect(title?.style.opacity).toBe("0");
    expect(root.querySelector("[data-clip-id='badge']")?.shadowRoot?.textContent).toContain(
      "Cut:0.000",
    );
    await runtime.seek(6);
    expect(title?.style.opacity).toBe("1");
    expect(seen).toEqual([0, 0.25]);
    await runtime.seek(0);
    expect(seen).toEqual([0, 0.25, 0]);
    runtime.dispose();
  });

  it("keeps a clip node when the title changes and remounts a scene when its parameters change", async () => {
    const graph = resolve(documentModel, () => undefined);
    const root = window.document.createElement("div");
    window.document.body.append(root);
    const runtime = createRuntime({
      document: window.document,
      root,
      graph,
      clock: installClock(window),
      scenes: {
        badge: {
          html: "<p>{{label}}</p>",
          css: "",
          module: defineScene({
            duration: 0.5,
            params: { label: { type: "string", default: "" } },
            setup(ctx) {
              ctx.onFrame(() => undefined);
            },
          }),
        },
      },
    });
    await runtime.seek(6);
    const title = root.querySelector("[data-clip-id='title']");
    const badge = root.querySelector("[data-clip-id='badge']");
    const retitled = resolve(
      {
        ...documentModel,
        revision: 2,
        tracks: documentModel.tracks.map((track) =>
          track.id === "type"
            ? {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.type === "text" ? { ...clip, text: "After" } : clip,
                ),
              }
            : {
                ...track,
                clips: track.clips.map((clip) =>
                  clip.type === "scene" ? { ...clip, params: { label: "Next" } } : clip,
                ),
              },
        ),
      },
      () => undefined,
    );
    await runtime.updateGraph(retitled);
    expect(root.querySelector("[data-clip-id='title']")).toBe(title);
    expect(title?.textContent).toBe("After");
    expect(root.querySelector("[data-clip-id='badge']")).not.toBe(badge);
    expect(runtime.frame).toBe(6);
    runtime.dispose();
  });
});
