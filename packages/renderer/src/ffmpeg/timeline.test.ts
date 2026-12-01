// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createProcessFfmpegRunner } from "./runner.js";
import { extractFrame, probeMediaFile, renderClips, renderPlan } from "./timeline.js";

const runner = createProcessFfmpegRunner();
let directory = "";

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "invook-timeline-"));
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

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
      quality: "final",
    });
    expect(info.durationSeconds).toBeGreaterThan(2.8);
    expect(info.durationSeconds).toBeLessThan(3.3);
    expect(info.width).toBe(320);
    expect(info.height).toBe(568);
    expect(info.hasAudio).toBe(true);

    const frame = await extractFrame(runner, { path: output, time: 1.5, maxHeight: 200 });
    expect([...frame.slice(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("plans one input per source and a fade at every join", () => {
    const info = { durationSeconds: 10, width: 1080, height: 1920, hasAudio: true, fps: 29.97 };
    const plan = renderPlan(
      [{ id: "a", path: "/a.mov", info }],
      [
        { sourceId: "a", in: 0, out: 2 },
        { sourceId: "a", in: 5, out: 6 },
      ],
      "preview",
    );
    expect(plan.inputs).toEqual(["/a.mov"]);
    expect([plan.width, plan.height]).toEqual([540, 960]);
    expect(plan.filter.match(/afade=t=in/g)).toHaveLength(2);
    expect(plan.filter).toContain("concat=n=2:v=1:a=1[v][a]");
    expect(() => renderPlan([], [], "final")).toThrow("nothing on the timeline");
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
