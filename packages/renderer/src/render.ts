// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, CDPSession, Page } from "puppeteer-core";
import { framesPerSecond } from "@invook/timeline";
import { ensureChrome } from "./browser/chrome.js";
import { createFrameClock, advanceFrameClock, type FrameClock } from "./browser/frame-clock.js";
import {
  type CaptureKind,
  launchChrome,
  launchPreviewChrome,
  openCapturePage,
} from "./browser/launch.js";
import { bundleRuntime } from "./bundle.js";
import { type LocalAsset, type RenderSource, prepareComposition, previewHtml } from "./compose.js";
import { mixGraphAudio, muxAudio } from "./audio/mix.js";
import { encodePngFrames, assertEvenFrameSize } from "./ffmpeg/encode.js";
import {
  assertH264Encoder,
  createProcessFfmpegRunner,
  ffmpegVersion,
  type FfmpegRunner,
} from "./ffmpeg/runner.js";
import { createFrameServer } from "./frames/source.js";
import { startLoopback, type ServedFile } from "./server/loopback.js";

export type RenderMetadata = {
  runtimeHash: string;
  chromeVersion: string;
  ffmpegVersion?: string;
  capture: CaptureKind;
};

export type StillResult = {
  png: Buffer;
  metadata: RenderMetadata;
  notes: string[];
};

export type VideoResult = {
  outputPath: string;
  frameCount: number;
  captureMs: number;
  encodeMs: number;
  framesPerSecond: number;
  metadata: RenderMetadata;
  notes: string[];
};

export type RenderOptions = RenderSource & {
  chromePath?: string;
  ffmpegPath?: string;
  capture?: CaptureKind;
  frameTimeoutMs?: number;
  ffmpeg?: FfmpegRunner;
  /** Output width. Height keeps the project aspect. Omit to render at project size. */
  outputWidth?: number;
};

export type DocumentScene = {
  id: string;
  files: readonly { path: string; content: string }[];
};

/** The still request Milestone 2's render backend already builds. */
export type DocumentStillRequest = {
  document: RenderSource["document"];
  frame: number;
  width: number;
  scenes: readonly DocumentScene[];
  assets?: Record<string, LocalAsset>;
};

declare global {
  interface Window {
    __invook?: {
      ready: boolean;
      seek(frame: number): Promise<void>;
    };
  }
}

export async function renderDocumentStill(request: DocumentStillRequest): Promise<{
  contentType: "image/png";
  bytes: Uint8Array;
  notes: string[];
  metadata: RenderMetadata;
}> {
  if (!(request.width > 0)) throw new Error("A still needs a positive output width.");
  const scenes: Record<string, Record<string, string>> = {};
  for (const scene of request.scenes) {
    scenes[scene.id] = Object.fromEntries(scene.files.map((file) => [file.path, file.content]));
  }
  const result = await renderStill({
    document: request.document,
    assets: request.assets ?? {},
    scenes,
    frame: request.frame,
    outputWidth: request.width,
  });
  return {
    contentType: "image/png",
    bytes: result.png,
    notes: result.notes,
    metadata: result.metadata,
  };
}

export async function captureFrames(
  options: RenderOptions & { frames: readonly number[] },
): Promise<{ pngs: Buffer[]; metadata: RenderMetadata; notes: string[] }> {
  const capture = options.capture ?? "begin-frame";
  return usingPage(options, capture, async ({ page, session, graph, notes, metadata, clock }) => {
    const pngs: Buffer[] = [];
    for (const frame of options.frames) {
      if (frame < 0 || frame >= graph.duration) {
        throw new Error(`Frame ${frame} is outside 0..${graph.duration - 1}.`);
      }
      await seekTo(page, frame, options.frameTimeoutMs ?? 10_000);
      pngs.push(await captureFrame(session, page, capture, frame, graph.fps, clock));
    }
    return { pngs, metadata, notes };
  });
}

/** Frame capture used by a chunk worker. `frames` are whole composition frames. */
export const renderFrames = captureFrames;

/** Half-open range `[frameStart, frameEnd)`, the shape of a planned chunk. */
export function renderFrameRange(
  options: RenderOptions & { frameStart: number; frameEnd: number },
): ReturnType<typeof renderFrames> {
  const frames: number[] = [];
  for (let frame = options.frameStart; frame < options.frameEnd; frame += 1) frames.push(frame);
  return renderFrames({ ...options, frames });
}

/**
 * The spike's slow line for a 1920×1080 CPU frame. `validate_project` times a
 * few frames with {@link timeSampleFrames} and warns when the result is below
 * this. Compare at that size (`outputWidth: 1920`); a smaller picture is faster
 * and will not trip the line.
 */
export const CPU_SLOW_FRAMES_PER_SECOND = 3;

export type SampleFrameTiming = {
  frame: number;
  milliseconds: number;
};

/**
 * Seek and capture a handful of frames and return how long each one took.
 * Nothing is encoded. One browser is launched, then closed.
 */
export async function timeSampleFrames(
  options: RenderOptions & { frames: readonly number[] },
): Promise<{
  samples: SampleFrameTiming[];
  framesPerSecond: number;
  belowCpuLine: boolean;
  metadata: RenderMetadata;
}> {
  if (options.frames.length === 0) throw new Error("timeSampleFrames needs at least one frame.");
  const capture = options.capture ?? "begin-frame";
  return usingPage(options, capture, async ({ page, session, graph, metadata, clock }) => {
    const samples: SampleFrameTiming[] = [];
    for (const frame of options.frames) {
      if (frame < 0 || frame >= graph.duration) {
        throw new Error(`Frame ${frame} is outside 0..${graph.duration - 1}.`);
      }
      const started = Date.now();
      await seekTo(page, frame, options.frameTimeoutMs ?? 10_000);
      await captureFrame(session, page, capture, frame, graph.fps, clock);
      samples.push({ frame, milliseconds: Date.now() - started });
    }
    const total = samples.reduce((sum, sample) => sum + sample.milliseconds, 0);
    const framesPerSecond = total > 0 ? samples.length / (total / 1000) : Number.POSITIVE_INFINITY;
    return {
      samples,
      framesPerSecond,
      belowCpuLine: framesPerSecond < CPU_SLOW_FRAMES_PER_SECOND,
      metadata,
    };
  });
}

export async function renderStill(
  options: RenderOptions & { frame: number },
): Promise<StillResult> {
  const capture = options.capture ?? "begin-frame";
  return usingPage(options, capture, async ({ page, session, graph, notes, metadata, clock }) => {
    if (options.frame < 0 || options.frame >= graph.duration) {
      throw new Error(`Frame ${options.frame} is outside 0..${graph.duration - 1}.`);
    }
    await seekTo(page, options.frame, options.frameTimeoutMs ?? 10_000);
    const png = await captureFrame(session, page, capture, options.frame, graph.fps, clock);
    return { png, metadata, notes };
  });
}

export async function renderVideo(
  options: RenderOptions & { outputPath: string },
): Promise<VideoResult> {
  const capture = options.capture ?? "begin-frame";
  const runner =
    options.ffmpeg ??
    (options.ffmpegPath
      ? createProcessFfmpegRunner(options.ffmpegPath)
      : createProcessFfmpegRunner());
  await assertH264Encoder(runner);
  // Every frame of this file uses the same capture path. A screenshot check is a
  // separate browser, launched without begin-frame flags.
  return usingPage(
    { ...options, ffmpeg: runner },
    capture,
    async ({ page, session, graph, notes, metadata, clock, files }) => {
      assertEvenFrameSize(graph.width, graph.height);
      if (graph.duration <= 0) throw new Error("The project has no frames.");
      const fps = framesPerSecond(graph.fps);
      const gop = Math.max(1, Math.round(fps));
      let captureMs = 0;
      const encodeStarted = Date.now();
      const audible = graph.audio.some((source) => !source.muted && source.volume > 0);
      const picturePath = audible ? `${options.outputPath}.video.mp4` : options.outputPath;
      async function* frames(): AsyncGenerator<Buffer> {
        for (let frame = 0; frame < graph.duration; frame += 1) {
          const started = Date.now();
          await seekTo(page, frame, options.frameTimeoutMs ?? 10_000);
          const png = await captureFrame(session, page, capture, frame, graph.fps, clock);
          captureMs += Date.now() - started;
          yield png;
        }
      }
      await encodePngFrames(runner, frames(), { fps, gop, outputPath: picturePath });
      if (audible) {
        const audioPath = `${options.outputPath}.audio.m4a`;
        const mixed = await mixGraphAudio(runner, graph, files, audioPath);
        if (!mixed) throw new Error("The timeline listed audio but the mix was empty.");
        await muxAudio(runner, picturePath, audioPath, options.outputPath);
        await rm(picturePath, { force: true });
        await rm(audioPath, { force: true });
      }
      const encodeMs = Date.now() - encodeStarted - captureMs;
      const version = await ffmpegVersion(runner);
      return {
        outputPath: options.outputPath,
        frameCount: graph.duration,
        captureMs,
        encodeMs: Math.max(0, encodeMs),
        framesPerSecond: graph.duration / (captureMs / 1000),
        metadata: { ...metadata, ffmpegVersion: version },
        notes,
      };
    },
  );
}

export async function withPreview<T>(
  options: RenderOptions,
  use: (session: {
    page: Page;
    graph: Awaited<ReturnType<typeof prepareComposition>>["graph"];
  }) => Promise<T>,
): Promise<T> {
  const executablePath = options.chromePath
    ? await ensureChrome(options.chromePath)
    : await ensureChrome();
  const bundled = await bundleRuntime();
  const loopback = await startLoopback();
  let browser: Browser | undefined;
  try {
    const scale = outputScale(options.document.settings.width, options.outputWidth);
    const prepared = await prepareComposition(options, loopback.origin, loopback.files, scale);
    loopback.html = previewHtml(prepared.payload, prepared.graph, scale);
    await publishBundle(bundled.directory, loopback.files);
    browser = await launchPreviewChrome(executablePath);
    const opened = await openCapturePage(browser, {
      kind: "screenshot",
      width: Math.max(1, Math.round(prepared.graph.width * scale)),
      height: Math.max(1, Math.round(prepared.graph.height * scale)),
      url: `${loopback.origin}/`,
      port: loopback.port,
    });
    const errors: string[] = [];
    opened.page.on("pageerror", (error) => {
      errors.push(error instanceof Error ? error.message : String(error));
    });
    try {
      await opened.page.waitForFunction("window.__invook && window.__invook.ready === true", {
        timeout: 15_000,
      });
    } catch (error) {
      const detail = errors.length > 0 ? ` ${errors.join("; ")}` : "";
      throw new Error(
        `The preview did not start.${detail}`,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
    return await use({ page: opened.page, graph: prepared.graph });
  } finally {
    await browser?.close();
    await loopback.close();
  }
}

async function usingPage<T>(
  options: RenderOptions,
  capture: CaptureKind,
  use: (session: {
    page: Page;
    session: CDPSession;
    graph: Awaited<ReturnType<typeof prepareComposition>>["graph"];
    notes: string[];
    metadata: RenderMetadata;
    clock: FrameClock;
    runner: FfmpegRunner;
    files: Map<string, ServedFile>;
  }) => Promise<T>,
): Promise<T> {
  const executablePath = options.chromePath
    ? await ensureChrome(options.chromePath)
    : await ensureChrome();
  const runner =
    options.ffmpeg ??
    (options.ffmpegPath
      ? createProcessFfmpegRunner(options.ffmpegPath)
      : createProcessFfmpegRunner());
  const bundled = await bundleRuntime();
  const loopback = await startLoopback();
  let browser: Browser | undefined;
  try {
    const scale = outputScale(options.document.settings.width, options.outputWidth);
    const prepared = await prepareComposition(options, loopback.origin, loopback.files, scale);
    loopback.resolveFrame = createFrameServer({
      graph: prepared.graph,
      assets: options.assets,
      ffmpeg: runner,
    });
    loopback.html = prepared.html;
    await publishBundle(bundled.directory, loopback.files);
    browser = await launchChrome(executablePath, capture);
    const opened = await openCapturePage(browser, {
      kind: capture,
      width: Math.max(1, Math.round(prepared.graph.width * scale)),
      height: Math.max(1, Math.round(prepared.graph.height * scale)),
      url: `${loopback.origin}/`,
      port: loopback.port,
    });
    const errors: string[] = [];
    opened.page.on("pageerror", (error) => {
      errors.push(error instanceof Error ? error.message : String(error));
    });
    try {
      await opened.page.waitForFunction("window.__invook && window.__invook.ready === true", {
        timeout: 15_000,
      });
    } catch (error) {
      const detail = errors.length > 0 ? ` ${errors.join("; ")}` : "";
      throw new Error(
        `The runtime did not start.${detail}`,
        error instanceof Error ? { cause: error } : undefined,
      );
    }
    const metadata: RenderMetadata = {
      runtimeHash: bundled.hash,
      chromeVersion: await browser.version(),
      capture,
    };
    return await use({
      page: opened.page,
      session: opened.session,
      graph: prepared.graph,
      notes: prepared.notes,
      metadata,
      clock: createFrameClock(),
      runner,
      files: loopback.files,
    });
  } finally {
    await browser?.close();
    await loopback.close();
  }
}

async function publishBundle(
  directory: string,
  files: Map<string, { body: Buffer; type: string }>,
): Promise<void> {
  const names = [
    "page.js",
    "preview.js",
    "scene-kit.js",
    "vendor/animejs.js",
    "vendor/motion.js",
    "vendor/lottie-web.js",
    "vendor/three.js",
    "vendor/d3.js",
  ];
  for (const name of names) {
    files.set(`/runtime/${name}`, {
      body: await readFile(join(directory, name)),
      type: "text/javascript; charset=utf-8",
    });
  }
}

function outputScale(projectWidth: number, outputWidth: number | undefined): number {
  if (outputWidth === undefined) return 1;
  if (!(projectWidth > 0)) throw new Error("The project width must be positive.");
  return outputWidth / projectWidth;
}

async function seekTo(page: Page, frame: number, timeoutMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Frame ${frame} exceeded ${timeoutMs}ms.`)),
      timeoutMs,
    );
  });
  try {
    await Promise.race([
      page.evaluate(async (next) => {
        const api = window.__invook;
        if (!api) throw new Error("The runtime is not installed.");
        await api.seek(next);
      }, frame),
      timeout,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function captureFrame(
  session: CDPSession,
  page: Page,
  capture: CaptureKind,
  frame: number,
  fps: { numerator: number; denominator: number },
  clock: FrameClock,
): Promise<Buffer> {
  if (capture === "screenshot") {
    const bytes = await page.screenshot({ type: "png", captureBeyondViewport: false });
    return Buffer.from(bytes);
  }
  // The picture comes from the runtime seek. The timestamp only has to move
  // forward: a backwards tick makes Chrome return the previous frame.
  // A fixed attempt count keeps a cold page and a warm page on the same path.
  const interval = (1000 * fps.denominator) / fps.numerator;
  let png: Buffer | undefined;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await session.send("HeadlessExperimental.beginFrame", {
      frameTimeTicks: advanceFrameClock(clock, interval),
      interval,
      screenshot: { format: "png" },
    });
    if (result.screenshotData) png = Buffer.from(result.screenshotData, "base64");
  }
  if (png) return png;
  throw new Error(`Begin-frame capture did not return a screenshot for frame ${frame}.`);
}
