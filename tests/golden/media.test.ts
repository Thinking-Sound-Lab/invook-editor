// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ensureChrome } from "../../packages/renderer/src/browser/chrome.js";
import { launchChrome } from "../../packages/renderer/src/browser/launch.js";
import { createFrameServer } from "../../packages/renderer/src/frames/source.js";
import {
  JPEG_QUALITY,
  opaqueFrameTransport,
} from "../../packages/renderer/src/frames/transport.js";
import {
  createProcessFfmpegRunner,
  sequenceProxyArguments,
  videoProxyArguments,
} from "../../packages/renderer/src/index.js";
import { renderVideo, withPreview } from "../../packages/renderer/src/index.js";
import type { LocalAsset, RenderSource } from "../../packages/renderer/src/compose.js";
import {
  resolve,
  sequenceSourceFrame,
  type ProjectDocument,
} from "../../packages/timeline/src/index.js";
import { decodePng, encodeRgbaPng } from "./png.js";

const runner = createProcessFfmpegRunner();
const fps = { numerator: 24, denominator: 1 };
const identity = { x: 0, y: 0, scale: 1, rotation: 0 };
const none = { kind: "none" as const };
const timing = { sourceIn: 0, speed: 1, volume: 1, fadeIn: 0, fadeOut: 0 };
const flags = { muted: false, hidden: false, locked: false };

describe("media in the engine", () => {
  it("keeps text over a video frame and can tell the frames apart at JPEG quality 2", async () => {
    const directory = await mkdtemp(join(tmpdir(), "invook-text-"));
    try {
      const plate = gradient(320, 180);
      const pngPath = join(directory, "plate.png");
      const jpegPath = join(directory, "plate.jpg");
      await writeFile(pngPath, encodeRgbaPng(320, 180, plate));
      await ffmpeg(["-y", "-i", pngPath, "-q:v", String(JPEG_QUALITY), "-frames:v", "1", jpegPath]);
      const overPng = await textOver(pngPath, "image/png");
      const overJpeg = await textOver(jpegPath, "image/jpeg");
      const interior = glyphInteriorDelta(overPng, overJpeg);
      expect(interior.samples).toBeGreaterThan(20);
      const transport = opaqueFrameTransport();
      if (transport === "jpeg-q2") {
        expect(interior.max).toBeLessThanOrEqual(2);
      } else {
        expect(transport).toBe("rgba");
      }
      const clip = await colorClip(directory);
      const source = titledVideo(clip.bytes);
      const graph = resolve(source.document, (assetId) => {
        const asset = source.assets[assetId];
        if (!asset) return undefined;
        return {
          id: assetId,
          kind: asset.kind,
          url: "http://127.0.0.1/clip",
          hasAudio: true,
          width: 320,
          height: 180,
          fps,
        };
      });
      const serve = createFrameServer({ graph, assets: source.assets, ffmpeg: runner });
      const first = await serve("/frames/picture/0");
      const second = await serve("/frames/picture/4");
      expect(first?.type).toBe(transport === "jpeg-q2" ? "image/jpeg" : "image/png");
      expect(second?.body.equals(first?.body ?? Buffer.alloc(0))).toBe(false);
      const rendered = join(directory, "titled.mp4");
      await renderVideo({ ...source, outputPath: rendered });
      const dark = meanRgb(await rgbFrame(rendered, 0, 320, 180), 320, 180);
      const light = meanRgb(await rgbFrame(rendered, 5, 320, 180), 320, 180);
      expect(light[0]).toBeGreaterThan(dark[0] + 40);
      expect(await firstLoudFrame(rendered, 24)).toBeGreaterThanOrEqual(3);
      expect(await firstLoudFrame(rendered, 24)).toBeLessThanOrEqual(5);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 180_000);

  it("maps all 240 frames of a 24 fps sequence onto the timeline", () => {
    for (let frame = 0; frame < 240; frame += 1) {
      expect(
        sequenceSourceFrame({
          timelineFrame: frame,
          start: 0,
          speed: 1,
          sourceIn: 0,
          projectFps: fps,
          assetFps: fps,
          frameCount: 240,
          atEnd: "hold",
        }),
      ).toBe(frame);
    }
  });

  it("puts each sequence frame on its timeline frame and composites the section 2.3 example", async () => {
    const directory = await mkdtemp(join(tmpdir(), "invook-seq-"));
    try {
      const frames = coloredFrames(8);
      const source = sequenceProject(frames);
      const rendered = join(directory, "sequence.mp4");
      await renderVideo({ ...source, outputPath: rendered });
      for (let frame = 0; frame < 8; frame += 1) {
        const rgb = await rgbFrame(rendered, frame, 160, 90);
        const painted = meanRgb(rgb, 160, 90, { x: 120, y: 10, w: 20, h: 20 });
        expect(
          closestColor(
            painted,
            frames.map((item) => item.color),
          ),
        ).toBe(frame);
      }
      const voice = await voiceover(directory);
      const example = blenderExample(frames, voice);
      const proxy = join(directory, "proxy.mp4");
      for (const [index, frame] of frames.entries()) {
        await writeFile(join(directory, `${String(index + 1).padStart(6, "0")}.png`), frame.png);
      }
      await ffmpeg(
        sequenceProxyArguments({
          pattern: join(directory, "%06d.png"),
          outputPath: proxy,
          fps: 24,
          pictureHeight: 90,
          stackedAlpha: true,
        }),
      );
      example.assets["frames"] = {
        ...example.assets["frames"],
        proxyBytes: await readFile(proxy),
      };
      const preview = await withPreview(example, async ({ page }) => {
        await page.evaluate(async () => {
          const previewWindow = globalThis as {
            __invook?: { seek(frame: number): Promise<void> };
          };
          await previewWindow.__invook?.seek(3);
        });
        const shot = Buffer.from(
          await page.screenshot({ type: "png", clip: { x: 0, y: 0, width: 160, height: 90 } }),
        );
        const raster = decodePng(shot);
        const painted = mean(raster.data, raster.width, { x: 120, y: 10, w: 12, h: 12 });
        const scene = mean(raster.data, raster.width, { x: 8, y: 8, w: 12, h: 12 });
        const caption = await page.evaluate(() => {
          const node = (
            globalThis as {
              document?: { querySelector(selector: string): { textContent: string | null } | null };
            }
          ).document?.querySelector("[data-invook-captions]");
          return node?.textContent ?? "";
        });
        return { painted, scene, caption };
      });
      expect(
        closestColor(
          preview.painted,
          frames.map((item) => item.color),
        ),
      ).toBe(3);
      expect(preview.scene[2]).toBeGreaterThan(preview.scene[0]);
      expect(preview.caption).toContain("Hello");
      const mixed = join(directory, "example.mp4");
      await renderVideo({ ...example, outputPath: mixed });
      const picture = await rgbFrame(mixed, 3, 160, 90);
      const painted = meanRgb(picture, 160, 90, { x: 120, y: 10, w: 20, h: 20 });
      const scene = meanRgb(picture, 160, 90, { x: 8, y: 8, w: 16, h: 16 });
      expect(
        closestColor(
          painted,
          frames.map((item) => item.color),
        ),
      ).toBe(3);
      expect(scene[2]).toBeGreaterThan(scene[0]);
      expect(scene[2]).toBeGreaterThan(80);
      expect(await firstLoudFrame(mixed, 24)).toBeLessThanOrEqual(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 180_000);

  it("previews an uploaded clip in sync and renders the tone with the picture", async () => {
    const directory = await mkdtemp(join(tmpdir(), "invook-sync-"));
    try {
      const clipPath = await flashClip(directory);
      const proxyPath = join(directory, "proxy.mp4");
      const wavPath = join(directory, "bed.wav");
      await ffmpeg(
        videoProxyArguments({
          inputPath: clipPath,
          outputPath: proxyPath,
          fps: 24,
          pictureHeight: 180,
          stackedAlpha: false,
        }),
      );
      await ffmpeg([
        "-y",
        "-i",
        clipPath,
        "-vn",
        "-c:a",
        "pcm_s16le",
        "-ar",
        "48000",
        "-ac",
        "2",
        wavPath,
      ]);
      const source = titledVideo(await readFile(clipPath), {
        proxyBytes: await readFile(proxyPath),
        audioBytes: await readFile(wavPath),
      });
      const drifts = await withPreview(source, async ({ page }) => {
        await page.evaluate(async () => {
          const previewWindow = globalThis as { __invook?: { play(): Promise<void> } };
          await previewWindow.__invook?.play();
        });
        await new Promise((resolve) => setTimeout(resolve, 280));
        return page.evaluate(() => {
          const previewWindow = globalThis as {
            __invook?: { measure(): { drifts: { seconds: number }[] } };
          };
          return previewWindow.__invook?.measure().drifts ?? [];
        });
      });
      expect(drifts.length).toBeGreaterThan(0);
      for (const drift of drifts)
        expect(Math.abs(drift.seconds)).toBeLessThanOrEqual(1 / 24 + 0.01);
      const rendered = join(directory, "sync.mp4");
      await renderVideo({ ...source, outputPath: rendered });
      const flash = firstBrightFrame(await framesOf(rendered, 8));
      const tone = await firstLoudFrame(rendered, 24);
      expect(Math.abs(tone - flash)).toBeLessThanOrEqual(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 180_000);
});

async function ffmpeg(args: string[]): Promise<void> {
  const result = await runner.exec(args);
  if (result.code !== 0) throw new Error(result.stderr.slice(-1500));
}

function gradient(width: number, height: number): Buffer {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      data[index] = x < width / 2 ? 20 : 210;
      data[index + 1] = Math.round((y / height) * 180);
      data[index + 2] = Math.round((x / width) * 80);
      data[index + 3] = 255;
    }
  }
  return data;
}

async function textOver(path: string, type: string): Promise<Buffer> {
  const bytes = await readFile(path);
  const html = `<!DOCTYPE html><style>
    html,body{margin:0;width:320px;height:180px;background:#000}
    img{position:absolute;inset:0;width:320px;height:180px}
    p{position:absolute;left:18px;top:16px;margin:0;font:700 32px sans-serif;color:#fff}
  </style><img src="data:${type};base64,${bytes.toString("base64")}"><p>Title</p>`;
  const browser = await launchChrome(await ensureChrome(), "screenshot");
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 320, height: 180, deviceScaleFactor: 1 });
    await page.setContent(html, { waitUntil: "load" });
    return Buffer.from(await page.screenshot({ type: "png" }));
  } finally {
    await browser.close();
  }
}

function glyphInteriorDelta(leftPng: Buffer, rightPng: Buffer): { max: number; samples: number } {
  const left = decodePng(leftPng);
  const right = decodePng(rightPng);
  let max = 0;
  let samples = 0;
  const box = { x: 18, y: 16, w: 120, h: 40 };
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const index = (y * left.width + x) * 4;
      const bright =
        (left.data[index] ?? 0) > 240 &&
        (left.data[index + 1] ?? 0) > 240 &&
        (left.data[index + 2] ?? 0) > 240;
      if (!bright) continue;
      samples += 1;
      max = Math.max(
        max,
        Math.abs((left.data[index] ?? 0) - (right.data[index] ?? 0)),
        Math.abs((left.data[index + 1] ?? 0) - (right.data[index + 1] ?? 0)),
        Math.abs((left.data[index + 2] ?? 0) - (right.data[index + 2] ?? 0)),
      );
    }
  }
  return { max, samples };
}

async function colorClip(directory: string): Promise<{ bytes: Uint8Array }> {
  const path = join(directory, "colors.mp4");
  await ffmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=black:s=320x180:r=24:d=1",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:sample_rate=48000:d=1",
    "-filter_complex",
    "[0:v]geq=lum='if(lt(N,4),32,232)':cb=128:cr=128,format=yuv420p[v];[1:a]adelay=167|167:all=1,aformat=sample_rates=48000:channel_layouts=stereo[a]",
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-frames:v",
    "8",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-ac",
    "2",
    path,
  ]);
  return { bytes: await readFile(path) };
}

function titledVideo(
  bytes: Uint8Array,
  extra: Pick<LocalAsset, "proxyBytes" | "audioBytes"> = {},
): RenderSource {
  return {
    document: {
      ...base(320, 180),
      tracks: [
        {
          id: "picture",
          kind: "video",
          ...flags,
          clips: [
            {
              id: "picture",
              type: "video",
              assetId: "clip",
              start: 0,
              duration: 8,
              transform: identity,
              opacity: 1,
              enter: none,
              exit: none,
              ...timing,
            },
          ],
        },
        {
          id: "titles",
          kind: "overlay",
          ...flags,
          clips: [
            {
              id: "title",
              type: "text",
              text: "Title",
              fontFamily: "Invook Inter",
              fontSize: 28,
              fill: "#ffffff",
              align: "left",
              start: 0,
              duration: 8,
              transform: { x: 16, y: 12, scale: 1, rotation: 0 },
              opacity: 1,
              enter: none,
              exit: none,
            },
          ],
        },
      ],
    },
    scenes: {},
    assets: {
      clip: {
        kind: "video",
        bytes,
        mediaType: "video/mp4",
        width: 320,
        height: 180,
        fps,
        hasAudio: true,
        ...extra,
      },
    },
  };
}

function coloredFrames(count: number): { png: Buffer; color: [number, number, number] }[] {
  const palette: [number, number, number][] = [
    [0, 0, 0],
    [220, 20, 20],
    [20, 200, 20],
    [20, 20, 220],
    [220, 220, 20],
    [220, 20, 220],
    [20, 200, 220],
    [230, 230, 230],
  ];
  return palette.slice(0, count).map((color) => {
    const data = Buffer.alloc(160 * 90 * 4);
    for (let y = 0; y < 90; y += 1) {
      for (let x = 0; x < 160; x += 1) {
        const index = (y * 160 + x) * 4;
        const ink = x >= 110 && x < 150 && y >= 8 && y < 48;
        data[index] = ink ? color[0] : 0;
        data[index + 1] = ink ? color[1] : 0;
        data[index + 2] = ink ? color[2] : 0;
        data[index + 3] = ink ? 255 : 0;
      }
    }
    return { png: encodeRgbaPng(160, 90, data), color };
  });
}

function sequenceProject(frames: { png: Buffer }[]): RenderSource {
  return {
    document: {
      ...base(160, 90),
      tracks: [
        {
          id: "frames",
          kind: "video",
          ...flags,
          clips: [
            {
              id: "frames",
              type: "sequence",
              assetId: "frames",
              start: 0,
              duration: frames.length,
              transform: identity,
              opacity: 1,
              enter: none,
              exit: none,
              sourceIn: 0,
              speed: 1,
              atEnd: "none",
            },
          ],
        },
      ],
    },
    scenes: {},
    assets: {
      frames: {
        kind: "sequence",
        bytes: frames[0]?.png ?? new Uint8Array(),
        frames: frames.map((frame, index) => ({ index, bytes: frame.png })),
        width: 160,
        height: 90,
        fps,
        frameCount: frames.length,
        hasAlpha: true,
      },
    },
  };
}

const sceneHtml = `<div class="stage"></div>\n`;
const sceneCss = `.stage { width: 100%; height: 100%; background: #2244aa; }\n`;
const sceneJs = `import { defineScene } from "@invook/scene-kit";
export default defineScene({
  setup(ctx) {
    const stage = ctx.root.querySelector(".stage");
    if (stage instanceof HTMLElement) stage.style.background = "#2244aa";
  },
});
`;

function blenderExample(frames: { png: Buffer }[], voice: Uint8Array): RenderSource {
  const htmlHash = sha256(sceneHtml);
  const cssHash = sha256(sceneCss);
  const jsHash = sha256(sceneJs);
  const document: ProjectDocument = {
    ...base(160, 90),
    scenes: [
      {
        id: "code",
        name: "Code",
        duration: frames.length,
        files: [
          { path: "scene.html", hash: htmlHash },
          { path: "scene.css", hash: cssHash },
          { path: "scene.js", hash: jsHash },
        ],
      },
    ],
    subtitleTracks: [
      {
        id: "captions",
        burnIn: true,
        cues: [{ id: "hello", start: 0, end: frames.length, text: "Hello" }],
        style: {
          fontFamily: "Invook Inter",
          fontSize: 18,
          color: "#ffffff",
          background: "#000000",
          position: "bottom",
        },
      },
    ],
    tracks: [
      {
        id: "code",
        kind: "video",
        ...flags,
        clips: [
          {
            id: "code",
            type: "scene",
            sceneId: "code",
            params: {},
            start: 0,
            duration: frames.length,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
          },
        ],
      },
      {
        id: "overlay",
        kind: "overlay",
        ...flags,
        clips: [
          {
            id: "frames",
            type: "sequence",
            assetId: "frames",
            start: 0,
            duration: frames.length,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
            sourceIn: 0,
            speed: 1,
            atEnd: "hold",
          },
        ],
      },
      {
        id: "voice",
        kind: "audio",
        ...flags,
        clips: [
          {
            id: "voice",
            type: "audio",
            assetId: "voice",
            start: 0,
            duration: frames.length,
            transform: identity,
            opacity: 1,
            enter: none,
            exit: none,
            ...timing,
          },
        ],
      },
    ],
  };
  return {
    document,
    scenes: { code: { "scene.html": sceneHtml, "scene.css": sceneCss, "scene.js": sceneJs } },
    assets: {
      frames: {
        kind: "sequence",
        frames: frames.map((frame, index) => ({ index, bytes: frame.png })),
        width: 160,
        height: 90,
        fps,
        frameCount: frames.length,
        hasAlpha: true,
      },
      voice: { kind: "audio", bytes: voice, mediaType: "audio/wav", hasAudio: true },
    },
  };
}

async function voiceover(directory: string): Promise<Uint8Array> {
  const path = join(directory, "voice.wav");
  await ffmpeg([
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:sample_rate=48000",
    "-t",
    "0.34",
    "-c:a",
    "pcm_s16le",
    "-ac",
    "2",
    path,
  ]);
  return readFile(path);
}

async function flashClip(directory: string): Promise<string> {
  const { bytes } = await colorClip(directory);
  const path = join(directory, "flash.mp4");
  await writeFile(path, bytes);
  return path;
}

function base(width: number, height: number): ProjectDocument {
  return {
    id: "media",
    schemaVersion: 1,
    revision: 1,
    settings: { width, height, fps, background: "#101010" },
    tracks: [],
    scenes: [],
    subtitleTracks: [],
  };
}

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

async function rgbFrame(
  path: string,
  index: number,
  width: number,
  height: number,
): Promise<Buffer> {
  const result = await runner.execBinary([
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    path,
    "-vf",
    `select=eq(n\\,${index})`,
    "-frames:v",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgb24",
    "pipe:1",
  ]);
  if (result.code !== 0 || result.stdout.length !== width * height * 3) {
    throw new Error(
      result.stderr.slice(-500) || `Frame ${index} was ${result.stdout.length} bytes.`,
    );
  }
  return result.stdout;
}

async function framesOf(path: string, count: number): Promise<Buffer[]> {
  const frames = [];
  for (let index = 0; index < count; index += 1) frames.push(await rgbFrame(path, index, 320, 180));
  return frames;
}

function firstBrightFrame(frames: Buffer[]): number {
  for (const [index, frame] of frames.entries()) {
    const value = meanRgb(frame, 320, 180, { x: 140, y: 80, w: 40, h: 20 })[0] ?? 0;
    if (value > 120) return index;
  }
  return -1;
}

async function firstLoudFrame(path: string, rate: number): Promise<number> {
  const result = await runner.execBinary([
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    path,
    "-vn",
    "-ac",
    "1",
    "-ar",
    "48000",
    "-f",
    "s16le",
    "pipe:1",
  ]);
  if (result.code !== 0) throw new Error(result.stderr.slice(-500));
  const copy = Buffer.from(result.stdout);
  const samples = new Int16Array(copy.buffer, copy.byteOffset, Math.floor(copy.byteLength / 2));
  for (let index = 0; index < samples.length; index += 1) {
    if (Math.abs(samples[index] ?? 0) > 2000) return Math.round((index / 48000) * rate);
  }
  throw new Error("The rendered file has no audible sample.");
}

function meanRgb(
  rgb: Buffer,
  width: number,
  height: number,
  box = { x: 0, y: 0, w: width, h: height },
): [number, number, number] {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const index = (y * width + x) * 3;
      red += rgb[index] ?? 0;
      green += rgb[index + 1] ?? 0;
      blue += rgb[index + 2] ?? 0;
      count += 1;
    }
  }
  return [red / count, green / count, blue / count];
}

function mean(
  rgba: Buffer,
  width: number,
  box: { x: number; y: number; w: number; h: number },
): [number, number, number] {
  let red = 0;
  let green = 0;
  let blue = 0;
  let count = 0;
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const index = (y * width + x) * 4;
      red += rgba[index] ?? 0;
      green += rgba[index + 1] ?? 0;
      blue += rgba[index + 2] ?? 0;
      count += 1;
    }
  }
  return [red / count, green / count, blue / count];
}

function closestColor(
  color: [number, number, number],
  palette: [number, number, number][],
): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [index, candidate] of palette.entries()) {
    const distance = Math.hypot(
      color[0] - candidate[0],
      color[1] - candidate[1],
      color[2] - candidate[2],
    );
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}
