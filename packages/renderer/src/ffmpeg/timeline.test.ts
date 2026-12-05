// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProcessFfmpegRunner, type FfmpegRunner } from "./runner.js";
import {
  createPartCache,
  extractFrame,
  outputSize,
  partArgs,
  planRender,
  probeMediaFile,
  renderClips,
} from "./timeline.js";

const runner = createProcessFfmpegRunner();
let directory = "";

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "invook-timeline-"));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

/** The real runner, counting the parts it encodes. */
function counting(): { runner: FfmpegRunner; parts: () => number } {
  let parts = 0;
  return {
    parts: () => parts,
    runner: {
      ...runner,
      exec(args) {
        if (args.includes("nut")) {
          parts += 1;
        }
        return runner.exec(args);
      },
    },
  };
}

describe("timeline render", () => {
  it("joins clips from a tall video with sound and a wide video without sound", async () => {
    const tall = await sample("tall.mp4", "320x568", true, 4);
    const wide = await sample("wide.mp4", "480x270", false, 3);
    const sources = [
      { id: "tall", path: tall, info: await probeMediaFile(runner, tall) },
      { id: "wide", path: wide, info: await probeMediaFile(runner, wide) },
    ];
    const output = join(directory, "out.mp4");
    const info = await renderClips(runner, {
      sources,
      clips: [
        { sourceId: "tall", in: 0, out: 1 },
        { sourceId: "wide", in: 1, out: 2 },
        { sourceId: "tall", in: 3, out: 4 },
      ],
      outputPath: output,
    });
    expect(info.durationSeconds).toBeGreaterThan(2.9);
    expect(info.durationSeconds).toBeLessThan(3.15);
    expect(info.width).toBe(320);
    expect(info.height).toBe(568);
    expect(info.hasAudio).toBe(true);

    const frame = await extractFrame(runner, { path: output, time: 1.5, maxHeight: 200 });
    expect([...frame.slice(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("keeps rendered parts, so a second render only joins and an edit re-renders one part", async () => {
    const talk = await sample("talk.mp4", "320x568", true, 8);
    const sources = [{ id: "s1", path: talk, info: await probeMediaFile(runner, talk) }];
    const cache = createPartCache(join(directory, "parts"));
    const clips = [
      { sourceId: "s1", in: 0.5, out: 1.5 },
      { sourceId: "s1", in: 5, out: 6 },
    ];
    const first = counting();
    await renderClips(first.runner, {
      sources,
      clips,
      outputPath: join(directory, "a.mp4"),
      cache,
    });
    expect(first.parts()).toBe(2);

    const again = counting();
    const info = await renderClips(again.runner, {
      sources,
      clips,
      outputPath: join(directory, "b.mp4"),
      cache,
    });
    expect(again.parts()).toBe(0);
    expect(info.durationSeconds).toBeGreaterThan(1.95);
    expect(info.durationSeconds).toBeLessThan(2.1);

    const edited = counting();
    await renderClips(edited.runner, {
      sources,
      clips: [clips[0]!, { sourceId: "s1", in: 5, out: 6.5 }],
      outputPath: join(directory, "c.mp4"),
      cache,
    });
    expect(edited.parts()).toBe(1);
  });

  it("plans parts on the frame grid, seeking past long gaps", () => {
    const info = { durationSeconds: 120, width: 2160, height: 3840, hasAudio: true, fps: 29.97 };
    const plan = planRender(
      [
        { id: "a", path: "/a.mov", info },
        { id: "b", path: "/b.mov", info },
      ],
      [
        { sourceId: "a", in: 1.01, out: 2.49 },
        { sourceId: "a", in: 3.2, out: 4 },
        { sourceId: "a", in: 9, out: 10 },
        { sourceId: "b", in: 0, out: 1 },
        { sourceId: "a", in: 0.001, out: 0.01 },
      ],
      "1080p",
    );
    expect([plan.width, plan.height, plan.fps]).toEqual([1080, 1920, 30]);
    expect(plan.parts.map((part) => [part.sourceId, part.start, part.end, part.frames])).toEqual([
      ["a", 1, 4, 69],
      ["a", 9, 10, 30],
      ["b", 0, 1, 30],
    ]);
    expect(plan.parts[0]!.pieces).toEqual([
      { in: 1, out: 2.5, frames: 45 },
      { in: 3.2, out: 4, frames: 24 },
    ]);
    const args = partArgs(plan, plan.parts[0]!, { id: "a", path: "/a.mov", info }, "/out.nut");
    expect(args.slice(args.indexOf("-ss"), args.indexOf("-ss") + 4)).toEqual([
      "-ss",
      "1.000",
      "-t",
      "3.033",
    ]);
    const graph = args[args.indexOf("-filter_complex") + 1]!;
    expect(graph).toContain("trim=start=2.200:end=3.000");
    expect(graph).toContain("atrim=end_sample=72000");
    expect(graph).toContain("concat=n=2:v=1:a=1[v][a]");
    expect(() => planRender([], [], "1080p")).toThrow("nothing on the timeline");
  });

  it("caps the export's short side, keeping the shape", () => {
    const portrait = { durationSeconds: 1, width: 2160, height: 3840, hasAudio: true, fps: 30 };
    expect(outputSize(portrait, "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(outputSize(portrait, "720p")).toEqual({ width: 720, height: 1280 });
    expect(outputSize(portrait, "source")).toEqual({ width: 2160, height: 3840 });
    const small = { ...portrait, width: 640, height: 360 };
    expect(outputSize(small, "1080p")).toEqual({ width: 640, height: 360 });
  });
});

async function sample(name: string, size: string, audio: boolean, duration: number) {
  const output = join(directory, name);
  const result = await runner.exec([
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=${size}:rate=30:duration=${duration}`,
    ...(audio ? ["-f", "lavfi", "-i", `sine=frequency=440:duration=${duration}`] : []),
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    ...(audio ? ["-c:a", "aac", "-shortest"] : []),
    output,
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr);
  }
  return output;
}
