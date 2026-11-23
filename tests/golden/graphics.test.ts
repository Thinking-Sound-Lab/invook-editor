// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { handler } from "../../functions/render/src/index.js";
import {
  captureFrames,
  timeSampleFrames,
  type VideoResult,
} from "../../packages/renderer/src/index.js";
import type { ProjectDocument } from "../../packages/timeline/src/index.js";
import { decodePng, encodeRgbaPng } from "./png.js";

const expectedDir = fileURLToPath(new URL("./expected/", import.meta.url));
const samples = [0, 4, 8, 11] as const;
const shuffled = [8, 0, 11, 4] as const;

const sceneHtml = `<div class="card"><p class="label">{{label}}</p><div class="bar"></div></div>\n`;
const sceneCss = `.card { position: absolute; left: 12px; bottom: 12px; }
.label { margin: 0; color: #f4f1ea; font-family: "Invook Inter", sans-serif; font-size: 18px; animation: rise 500ms linear both; }
.bar { height: 10px; background: #3dd6c6; }
@keyframes rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
`;
const sceneJs = `import { defineScene, interpolate } from "@invook/scene-kit";
export default defineScene({
  duration: 0.5,
  params: { label: { type: "string", default: "Scene" } },
  setup(ctx) {
    const bar = ctx.root.querySelector(".bar");
    ctx.onFrame((time) => {
      if (!(bar instanceof HTMLElement)) return;
      bar.style.width = interpolate(time, [0, 0.5], [8, 120]) + "px";
    });
  },
});
`;

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };
const media = { sourceIn: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 };
const flags = { muted: false, hidden: false, locked: false };

function project(): ProjectDocument {
  return {
    id: "graphics",
    schemaVersion: 1,
    revision: 1,
    settings: {
      width: 320,
      height: 180,
      fps: { numerator: 24, denominator: 1 },
      background: "#1b2433",
    },
    tracks: [
      {
        id: "base",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "panel",
            type: "shape",
            shape: "rect",
            fill: "#e24a4a",
            width: 100,
            height: 64,
            start: 0,
            duration: 12,
            transform: { x: 28, y: 58, scale: 1, rotation: 0 },
            opacity: 1,
            enter: none,
            exit: none,
          },
        ],
      },
      {
        id: "media",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "mark",
            type: "image",
            assetId: "mark",
            start: 0,
            duration: 12,
            transform: { x: 226, y: 54, scale: 1.5, rotation: 0 },
            opacity: 1,
            enter: none,
            exit: none,
            ...media,
          },
        ],
      },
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
            fontSize: 42,
            fill: "#f4f1ea",
            align: "center",
            start: 0,
            duration: 12,
            transform: { x: 0, y: 8, scale: 1, rotation: 0 },
            opacity: 1,
            enter: { kind: "fade", duration: 8 },
            exit: none,
          },
        ],
      },
      {
        id: "code",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "lower",
            type: "scene",
            sceneId: "lower",
            start: 0,
            duration: 12,
            params: { label: "Scene" },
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
        id: "lower",
        name: "Lower third",
        duration: 12,
        files: [
          { path: "scene.html", hash: sha256(sceneHtml) },
          { path: "scene.css", hash: sha256(sceneCss) },
          { path: "scene.js", hash: sha256(sceneJs) },
        ],
      },
    ],
    subtitleTracks: [],
  };
}

function markPng(): Buffer {
  const size = 48;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const inside = x >= 8 && x < 40 && y >= 8 && y < 40;
      const offset = (y * size + x) * 4;
      rgba[offset] = inside ? 61 : 0;
      rgba[offset + 1] = inside ? 214 : 0;
      rgba[offset + 2] = inside ? 198 : 0;
      rgba[offset + 3] = inside ? 255 : 0;
    }
  }
  return encodeRgbaPng(size, size, rgba);
}

function source(directory: string) {
  return {
    document: project(),
    assets: {
      mark: {
        kind: "image" as const,
        path: join(directory, "mark.png"),
        mediaType: "image/png",
        hasAlpha: true,
        width: 48,
        height: 48,
      },
    },
    scenes: {
      lower: { "scene.html": sceneHtml, "scene.css": sceneCss, "scene.js": sceneJs },
    },
  };
}

describe("graphics golden frames", () => {
  it("matches the seek order, the committed frames and a silent MP4", async () => {
    const directory = await mkdtemp(join(tmpdir(), "invook-golden-"));
    try {
      await writeFile(join(directory, "mark.png"), markPng());
      const input = source(directory);
      const ordered = await captureFrames({ ...input, frames: samples });
      const scrambled = await captureFrames({ ...input, frames: shuffled });
      const byFrame = new Map<number, Buffer>();
      samples.forEach((frame, index) => {
        const png = ordered.pngs[index];
        if (png) byFrame.set(frame, png);
      });
      shuffled.forEach((frame, index) => {
        const again = scrambled.pngs[index];
        const first = byFrame.get(frame);
        expect(again && first && decodePng(again).data.equals(decodePng(first).data)).toBe(true);
      });

      const update = process.env["INVOOK_UPDATE_GOLDEN"] === "1";
      for (const frame of samples) {
        const actual = byFrame.get(frame);
        if (!actual) throw new Error(`Missing frame ${frame}.`);
        const path = join(expectedDir, `frame-${frame}.png`);
        if (update) {
          await mkdir(expectedDir, { recursive: true });
          await writeFile(path, actual);
          continue;
        }
        const expected = decodePng(await readFile(path));
        const got = decodePng(actual);
        expect(got.width).toBe(expected.width);
        expect(got.height).toBe(expected.height);
        expect(got.data.equals(expected.data)).toBe(true);
      }

      const outputPath = join(directory, "graphics.mp4");
      const video = await handler({ ...input, kind: "video", outputPath });
      if (!isVideoResult(video))
        throw new Error("The video handler did not return a render result.");
      expect(video.frameCount).toBe(12);
      expect(video.metadata.capture).toBe("begin-frame");
      expect(video.metadata.chromeVersion).toContain("158.0.8127.36");
      expect(video.framesPerSecond).toBeGreaterThan(0);
      const probe = await ffprobe(outputPath);
      expect(probe).toMatchObject({
        codec: "h264",
        width: 320,
        height: 180,
        frames: 12,
        audio: false,
      });
      const timed = await timeSampleFrames({ ...input, frames: samples });
      expect(timed.samples.map((sample) => sample.frame)).toEqual([...samples]);
      expect(timed.belowCpuLine).toBe(timed.framesPerSecond < 3);
      expect(timed.metadata.capture).toBe("begin-frame");

      const shot = await captureFrames({ ...input, frames: [0], capture: "screenshot" });
      const shotPng = shot.pngs[0];
      if (!shotPng) throw new Error("Screenshot capture returned no frame.");
      const shotRaster = decodePng(shotPng);
      expect(shotRaster.width).toBe(320);
      expect(shotRaster.height).toBe(180);

      console.info(
        JSON.stringify({
          framesPerSecond: Number(video.framesPerSecond.toFixed(2)),
          captureMs: video.captureMs,
          sampleFramesPerSecond: Number(timed.framesPerSecond.toFixed(2)),
          sampleMs: timed.samples.map((sample) => sample.milliseconds),
          chrome: video.metadata.chromeVersion,
          ffmpeg: video.metadata.ffmpegVersion,
        }),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 300_000);
});

function isVideoResult(value: unknown): value is VideoResult {
  return Boolean(
    value && typeof value === "object" && "frameCount" in value && "metadata" in value,
  );
}

function ffprobe(
  path: string,
): Promise<{ codec: string; width: number; height: number; frames: number; audio: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-show_entries",
        "stream=codec_type,codec_name,width,height,nb_read_frames",
        "-of",
        "json",
        path,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(Buffer.concat(stderr).toString("utf8")));
        return;
      }
      const parsed = JSON.parse(Buffer.concat(stdout).toString("utf8")) as {
        streams?: {
          codec_type?: string;
          codec_name?: string;
          width?: number;
          height?: number;
          nb_read_frames?: string;
        }[];
      };
      const video = parsed.streams?.find((stream) => stream.codec_type === "video");
      const audio = parsed.streams?.some((stream) => stream.codec_type === "audio") ?? false;
      resolve({
        codec: video?.codec_name ?? "",
        width: video?.width ?? 0,
        height: video?.height ?? 0,
        frames: Number(video?.nb_read_frames ?? 0),
        audio,
      });
    });
  });
}
