// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { StoryPlan } from "@invook/core";
import {
  captionsItem,
  createTimeline,
  layerTracks,
  videoClips,
  zoomItems,
  type Timeline,
} from "@invook/schema";
import { describe, expect, it } from "vitest";
import { editingTool, editingTools } from "./tools.js";
import type { EditorWorkspace, SourceVideo } from "./workspace.js";

const source: SourceVideo = {
  id: "s1",
  filename: "talk.mov",
  durationSeconds: 6,
  width: 1080,
  height: 1920,
  hasAudio: true,
};

type Words = readonly { text: string; start: number; end: number }[];

function workspace(options: {
  readonly sources?: readonly SourceVideo[];
  readonly words?: Words;
  /** Words for each source, in place of `words`. */
  readonly wordsBy?: Readonly<Record<string, Words>>;
  readonly transcribeFails?: boolean;
  /** What the language model reads, or the error it fails with. */
  readonly story?: StoryPlan | Error;
}): {
  workspace: EditorWorkspace;
  current: () => Timeline;
  saves: () => number;
  storyCalls: () => readonly (readonly string[])[];
} {
  const sources = options.sources ?? [source];
  let timeline: Timeline | null = sources.length > 0 ? createTimeline(sources) : null;
  let saves = 0;
  const storyCalls: (readonly string[])[] = [];
  const read = (): Timeline => {
    if (!timeline) {
      throw new Error("No video has been added yet.");
    }
    return timeline;
  };
  return {
    current: read,
    saves: () => saves,
    storyCalls: () => storyCalls,
    workspace: {
      sources: () => sources,
      noSourcesHint: () => "Upload one at https://example.test/upload.",
      canTranscribe: () => options.words !== undefined || options.wordsBy !== undefined,
      transcript: async (sourceId) => {
        if (options.transcribeFails) {
          throw new Error("The audio is over the 25 MB limit.");
        }
        return { words: options.wordsBy?.[sourceId] ?? options.words ?? [] };
      },
      canReadStory: () => options.story !== undefined,
      story: async (sourceIds) => {
        storyCalls.push(sourceIds);
        if (!options.story || options.story instanceof Error) {
          throw options.story ?? new Error("No language model.");
        }
        return options.story;
      },
      silences: async () => [{ start: 2, end: 4 }],
      scenes: async () => [],
      frame: async () => new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
      contactSheet: async () => ({ jpeg: new Uint8Array([0xff, 0xd8]), times: [0, 1] }),
      timeline: read,
      saveTimeline: async (next) => {
        timeline = next;
        saves += 1;
      },
      render: async () => ({
        url: "https://example.test/v1/media/ast_1?token=t",
        filename: "cut-ast_1.mp4",
        durationSeconds: 4,
        revision: read().revision,
      }),
    },
  };
}

describe("editing tools", () => {
  it("say how to add a video when a project has none", async () => {
    const result = await editingTool("list_sources")!.run(workspace({ sources: [] }).workspace, {});
    expect(result.text).toBe(
      "No video is in this project yet. Upload one at https://example.test/upload.",
    );
  });

  it("cut from the sound level when the transcript holds no speech", async () => {
    const { workspace: ws, current } = workspace({ words: [] });
    const result = await editingTool("rough_cut")!.run(ws, { sourceId: "s1" });
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("from the sound level (no speech was found)");
    expect(current().revision).toBe(1);
  });

  it("cut every source at once, in order and in one revision, when no source is named", async () => {
    const second: SourceVideo = { ...source, id: "s2", filename: "second.mov", durationSeconds: 5 };
    const {
      workspace: ws,
      current,
      saves,
    } = workspace({
      sources: [source, second],
      words: [
        { text: "Hello", start: 0.5, end: 0.9 },
        { text: "um", start: 1.2, end: 1.5 },
        { text: "world.", start: 2.0, end: 2.4 },
      ],
    });
    const result = await editingTool("rough_cut")!.run(ws, {});
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("Draft for s1 from word times");
    expect(result.text).toContain("Draft for s2 from word times");
    expect(result.text).toContain('filler: "um"');
    expect(saves()).toBe(1);
    const clips = videoClips(current());
    expect(clips.map((clip) => clip.sourceId)).toEqual(["s1", "s1", "s2", "s2"]);
    for (const clip of clips) {
      expect(clip.out <= 1.2 || clip.in >= 1.5).toBe(true);
    }
  });

  it("drop the earlier take of a line said twice, and say so", async () => {
    const { workspace: ws, current } = workspace({
      words: [
        { text: "so", start: 0.5, end: 0.7 },
        { text: "today", start: 0.75, end: 1.1 },
        { text: "so", start: 2.2, end: 2.4 },
        { text: "today", start: 2.45, end: 2.8 },
        { text: "we", start: 2.85, end: 3.0 },
        { text: "start.", start: 3.05, end: 3.5 },
      ],
      story: {
        summary: "Where to start.",
        changes: "Kept the recorded order.",
        cuts: { s1: [{ from: 0, to: 1, note: "said again at 2.2s" }] },
        order: [],
      },
    });
    const result = await editingTool("rough_cut")!.run(ws, {});
    expect(result.text).toContain("Draft for s1 from word times, without retakes");
    expect(result.text).toContain('retake: "so today"');
    expect(result.text).toContain("What it says: Where to start.\nOrder: the recorded order.");
    expect(videoClips(current())).toEqual([{ id: "c1", sourceId: "s1", in: 2.18, out: 3.54 }]);
    const kept = await editingTool("rough_cut")!.run(ws, { retakes: false, apply: false });
    expect(kept.text).toContain("Draft for s1 from word times:");
  });

  it("read every take as one story: drop the weaker take and move the hook to the front", async () => {
    const take2: SourceVideo = { ...source, id: "s2", filename: "take2.mov", durationSeconds: 5 };
    const body = [
      { text: "Grind", start: 0.5, end: 0.8 },
      { text: "the", start: 0.85, end: 0.95 },
      { text: "beans.", start: 1.0, end: 1.4 },
    ];
    const {
      workspace: ws,
      current,
      storyCalls,
    } = workspace({
      sources: [source, take2],
      wordsBy: {
        s1: body,
        s2: [
          ...body,
          { text: "Want", start: 2.0, end: 2.3 },
          { text: "better", start: 2.35, end: 2.7 },
          { text: "coffee?", start: 2.75, end: 3.2 },
        ],
      },
      story: {
        summary: "How to make better coffee.",
        changes: "Moved the question to the front as the hook.",
        cuts: { s1: [{ from: 0, to: 2, note: "better take in s2" }] },
        order: [
          { sourceId: "s2", word: 3 },
          { sourceId: "s2", word: 0 },
        ],
      },
    });
    const result = await editingTool("rough_cut")!.run(ws, {});
    expect(storyCalls()).toEqual([["s1", "s2"]]);
    expect(result.text).toContain('retake: "Grind the beans."');
    expect(result.text).toContain("What it says: How to make better coffee.");
    expect(result.text).toContain("Order: Moved the question to the front as the hook.");
    // Take 1 comes off the timeline; take 2 opens on its question.
    expect(
      videoClips(current()).map(({ sourceId, in: from, out }) => [sourceId, from, out]),
    ).toEqual([
      ["s2", 1.98, 3.24],
      ["s2", 0.48, 1.44],
    ]);
    const inOrder = await editingTool("rough_cut")!.run(ws, { reorder: false, apply: false });
    expect(inOrder.text).toContain("Order: the recorded order.");
  });

  it("keep the recorded order and every take when the language model fails", async () => {
    const { workspace: ws, current } = workspace({
      words: [
        { text: "one.", start: 0.5, end: 0.9 },
        { text: "two.", start: 2.0, end: 2.4 },
      ],
      story: new Error("the model is busy"),
    });
    const result = await editingTool("rough_cut")!.run(ws, {});
    expect(result.text).toContain(
      "The language model did not read the story (the model is busy), so no retakes were cut and the takes keep their order.",
    );
    expect(videoClips(current()).map((clip) => clip.in)).toEqual([0.48, 1.98]);
  });

  it("fall back to the sound level when the speech service fails", async () => {
    const { workspace: ws, current } = workspace({ words: [], transcribeFails: true });
    const result = await editingTool("rough_cut")!.run(ws, {});
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain(
      "from the sound level (word times failed: The audio is over the 25 MB limit.)",
    );
    expect(videoClips(current())).toHaveLength(2);
  });

  it("turn bad input into a refusal instead of throwing", async () => {
    const result = await editingTool("contact_sheet")!.run(workspace({}).workspace, {
      sourceId: "s1",
      start: 0,
    });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/^Refused: /);
    const missing = await editingTool("find_scenes")!.run(workspace({}).workspace, {
      sourceId: "s7",
    });
    expect(missing).toEqual({
      text: "Refused: There is no source called s7. Sources: s1.",
      isError: true,
    });
  });

  it("return frames as JPEG images and the render's link", async () => {
    const { workspace: ws } = workspace({});
    const frames = await editingTool("look")!.run(ws, {
      frames: [
        { at: "output", time: 1 },
        { at: "output", time: 99 },
      ],
    });
    expect(frames.images).toHaveLength(1);
    expect(frames.text).toContain("the cut is only 0:06.0 long");
    const rendered = await editingTool("render")!.run(ws, {});
    expect(rendered.render?.url).toBe("https://example.test/v1/media/ast_1?token=t");
    expect(rendered.text).toContain("https://example.test/v1/media/ast_1?token=t");
  });

  it("caption the cut from the transcript, and say server renders leave layers out", async () => {
    const { workspace: ws, current } = workspace({
      words: [
        { text: "hello", start: 0.5, end: 0.9 },
        { text: "there.", start: 1, end: 1.4 },
      ],
    });
    const result = await editingTool("add_captions")!.run(ws, { style: "clean", position: "top" });
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("Captioned 2 words in clean style at the top.");
    expect(captionsItem(layerTracks(current()))).toMatchObject({ preset: "clean", position: 0.2 });
    const fixed = await editingTool("edit_timeline")!.run(ws, {
      edits: [{ op: "set_caption_text", sourceId: "s1", start: 0.5, end: 0.9, text: "hi" }],
    });
    expect(fixed.isError).toBeUndefined();
    expect(captionsItem(layerTracks(current()))?.words[0]?.text).toBe("hi");
    const read = await editingTool("get_timeline")!.run(ws, { includeText: false });
    expect(read.text).toContain(
      't1 "Captions": c1 captions, clean preset, centred 20% down the picture, 2 words.',
    );
    const rendered = await editingTool("render")!.run(ws, {});
    expect(rendered.text).toContain(
      "Layers (captions, zooms, text, motion, pictures and added audio) are not in server renders yet.",
    );
  });

  it("refuse captions without word times", async () => {
    const result = await editingTool("add_captions")!.run(workspace({}).workspace, {});
    expect(result.text).toContain("Captions need word times");
    expect(result.text).not.toContain("Captioned");
  });

  it("zoom on the beat, and remove the zooms again", async () => {
    const { workspace: ws, current } = workspace({});
    await editingTool("edit_timeline")!.run(ws, {
      edits: [
        {
          op: "set_clips",
          clips: [
            { sourceId: "s1", in: 0, out: 2 },
            { sourceId: "s1", in: 3, out: 5 },
          ],
        },
      ],
    });
    const zoomed = await editingTool("auto_zoom")!.run(ws, {});
    expect(zoomed.text).toContain("Added 1 zooms at 1.15x.");
    expect(zoomItems(layerTracks(current()))).toEqual([
      {
        id: "z1",
        kind: "zoom",
        sourceId: "s1",
        start: 3,
        end: 5,
        scale: 1.15,
        x: 0.5,
        y: 0.4,
        motion: "punch",
      },
    ]);
    await editingTool("auto_zoom")!.run(ws, { remove: true });
    expect(layerTracks(current())).toEqual([]);
  });

  it("apply a template as ordinary items", async () => {
    const { workspace: ws, current } = workspace({
      words: [
        { text: "Three", start: 0.5, end: 0.9 },
        { text: "tips.", start: 1, end: 1.4 },
      ],
    });
    const result = await editingTool("apply_template")!.run(ws, { template: "bold" });
    expect(result.isError).toBeUndefined();
    expect(result.text).toContain("Applied Bold.");
    expect(layerTracks(current()).map((track) => track.name)).toEqual([
      "Captions",
      "Text",
      "Motion",
    ]);
    const again = await editingTool("apply_template")!.run(ws, { template: "clean", name: "Ada" });
    expect(again.text).toContain("Applied Clean.");
    expect(layerTracks(current()).map((track) => track.name)).toEqual(["Captions", "Text"]);
  });

  it("have unique names that agents can call", () => {
    const names = editingTools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names.every((name) => /^[a-z_]+$/.test(name))).toBe(true);
  });
});
