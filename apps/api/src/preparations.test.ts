// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { Platform } from "@invook/core";
import type { EditorWorkspace } from "@invook/editor";
import type { Principal } from "@invook/ports";
import { applyTimelineEdits, createTimeline, type Timeline } from "@invook/schema";
import { Preparations, uncutSources, type CutVideos } from "./preparations.js";

const sources = [
  { id: "s1", filename: "a.mov", durationSeconds: 10, revision: 0 },
  { id: "s2", filename: "b.mov", durationSeconds: 6, revision: 0 },
];

/** A workspace that holds only videos and a timeline: all a pass reads. */
function workspace(timeline: Timeline): EditorWorkspace {
  return { sources: () => sources, timeline: () => timeline } as unknown as EditorWorkspace;
}

function opening(timeline: Timeline) {
  let opened = 0;
  return {
    opened: () => opened,
    workspaces: {
      open: async () => {
        opened += 1;
        await Promise.resolve();
        return workspace(timeline) as never;
      },
    },
  };
}

/** A cut that finishes when the test says so. */
function heldCut() {
  const calls: { sourceIds: readonly string[]; all: boolean }[] = [];
  let finish: (reply: string) => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const cut: CutVideos = (_, sourceIds, all) => {
    calls.push({ sourceIds, all });
    return new Promise((resolve, reject) => {
      finish = resolve;
      fail = reject;
    });
  };
  return { cut, calls, finish: (reply: string) => finish(reply), fail: (e: Error) => fail(e) };
}

const platform = {} as Platform;
const principal = {} as Principal;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("the first pass", () => {
  it("finds the videos that still play in full", () => {
    const fresh = createTimeline(sources);
    expect(uncutSources(workspace(fresh))).toEqual(["s1", "s2"]);
    const cut = applyTimelineEdits(
      fresh,
      [{ op: "remove_source_range", sourceId: "s1", start: 2, end: 3 }],
      sources,
    );
    expect(uncutSources(workspace(cut))).toEqual(["s2"]);
  });

  it("cuts every new video in the background, once, and hands the reply out once", async () => {
    const held = heldCut();
    const open = opening(createTimeline(sources));
    const preparations = new Preparations(open.workspaces, held.cut);
    // The upload page and the editor ask at the same moment: one pass starts.
    const [first, second] = await Promise.all([
      preparations.start(platform, principal, "p1"),
      preparations.start(platform, principal, "p1"),
    ]);
    expect(first).toMatchObject({ state: "cutting", videos: 2 });
    expect(second).toBe(first);
    expect(open.opened()).toBe(1);
    expect(held.calls).toEqual([{ sourceIds: ["s1", "s2"], all: true }]);
    expect(preparations.status("p1")).toMatchObject({ state: "cutting" });
    held.finish("Rough cut: 12 cuts.");
    await settle();
    expect(preparations.status("p1")).toEqual({ state: "ready", reply: "Rough cut: 12 cuts." });
    expect(preparations.status("p1")).toEqual({ state: "ready", reply: null });
  });

  it("says why a pass failed, and starts it again when asked", async () => {
    const held = heldCut();
    const preparations = new Preparations(opening(createTimeline(sources)).workspaces, held.cut);
    await preparations.start(platform, principal, "p1");
    held.fail(new Error("The speech service is down."));
    await settle();
    expect(preparations.status("p1")).toEqual({
      state: "failed",
      message: "The speech service is down.",
    });
    expect(await preparations.start(platform, principal, "p1")).toMatchObject({
      state: "cutting",
    });
    expect(held.calls).toHaveLength(2);
  });

  it("is ready at once when every video has been cut", async () => {
    const held = heldCut();
    const cut = applyTimelineEdits(
      createTimeline(sources),
      [
        { op: "remove_source_range", sourceId: "s1", start: 0, end: 1 },
        { op: "remove_source_range", sourceId: "s2", start: 0, end: 1 },
      ],
      sources,
    );
    const preparations = new Preparations(opening(cut).workspaces, held.cut);
    expect(await preparations.start(platform, principal, "p1")).toEqual({
      state: "ready",
      reply: null,
    });
    expect(held.calls).toEqual([]);
  });
});
