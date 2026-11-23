// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Browser, CDPSession, Page } from "puppeteer-core";
import { framesPerSecond } from "@invook/timeline";
import { ensureChrome } from "./browser/chrome.js";
import { type CaptureKind, launchChrome, openCapturePage } from "./browser/launch.js";
import { bundleRuntime } from "./bundle.js";
import { type RenderSource, prepareComposition } from "./compose.js";
import { encodePngFrames, assertEvenFrameSize } from "./ffmpeg/encode.js";
import {
  assertH264Encoder,
  createProcessFfmpegRunner,
  ffmpegVersion,
  type FfmpegRunner,
} from "./ffmpeg/runner.js";
import { startLoopback } from "./server/loopback.js";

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
};

declare global {
  interface Window {
    __invook?: {
      ready: boolean;
      seek(frame: number): Promise<void>;
    };
  }
}

export async function captureFrames(
  options: RenderOptions & { frames: readonly number[] },
): Promise<{ pngs: Buffer[]; metadata: RenderMetadata; notes: string[] }> {
  const capture = options.capture ?? "begin-frame";
  return usingPage(options, capture, async ({ page, session, graph, notes, metadata }) => {
    const pngs: Buffer[] = [];
    for (const frame of options.frames) {
      if (frame < 0 || frame >= graph.duration) {
        throw new Error(`Frame ${frame} is outside 0..${graph.duration - 1}.`);
      }
      await seekTo(page, frame, options.frameTimeoutMs ?? 10_000);
      pngs.push(await captureFrame(session, page, capture, frame, graph.fps));
    }
    return { pngs, metadata, notes };
  });
}

export async function renderStill(
  options: RenderOptions & { frame: number },
): Promise<StillResult> {
  const capture = options.capture ?? "begin-frame";
  return usingPage(options, capture, async ({ page, session, graph, notes, metadata }) => {
    if (options.frame < 0 || options.frame >= graph.duration) {
      throw new Error(`Frame ${options.frame} is outside 0..${graph.duration - 1}.`);
    }
    await seekTo(page, options.frame, options.frameTimeoutMs ?? 10_000);
    const png = await captureFrame(session, page, capture, options.frame, graph.fps);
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
  return usingPage(options, capture, async ({ page, session, graph, notes, metadata }) => {
    assertEvenFrameSize(graph.width, graph.height);
    if (graph.duration <= 0) throw new Error("The project has no frames.");
    const fps = framesPerSecond(graph.fps);
    const gop = Math.max(1, Math.round(fps));
    let captureMs = 0;
    const encodeStarted = Date.now();
    async function* frames(): AsyncGenerator<Buffer> {
      for (let frame = 0; frame < graph.duration; frame += 1) {
        const started = Date.now();
        await seekTo(page, frame, options.frameTimeoutMs ?? 10_000);
        const png = await captureFrame(session, page, capture, frame, graph.fps);
        captureMs += Date.now() - started;
        yield png;
      }
    }
    await encodePngFrames(runner, frames(), { fps, gop, outputPath: options.outputPath });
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
  });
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
  }) => Promise<T>,
): Promise<T> {
  const executablePath = options.chromePath
    ? await ensureChrome(options.chromePath)
    : await ensureChrome();
  const bundled = await bundleRuntime();
  const loopback = await startLoopback();
  let browser: Browser | undefined;
  try {
    const prepared = await prepareComposition(options, loopback.origin, loopback.files);
    loopback.html = prepared.html;
    await publishBundle(bundled.directory, loopback.files);
    browser = await launchChrome(executablePath);
    const opened = await openCapturePage(browser, {
      kind: capture,
      width: prepared.graph.width,
      height: prepared.graph.height,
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
): Promise<Buffer> {
  if (capture === "screenshot") {
    const bytes = await page.screenshot({ type: "png", captureBeyondViewport: false });
    return Buffer.from(bytes);
  }
  // Virtual time only moves forward. The frame's appearance comes from the
  // runtime seek, so the timestamp here is not the composition clock.
  // A fixed attempt count keeps a cold page and a warm page on the same path.
  const interval = (1000 * fps.denominator) / fps.numerator;
  let png: Buffer | undefined;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const result = await session.send("HeadlessExperimental.beginFrame", {
      interval,
      screenshot: { format: "png" },
    });
    if (result.screenshotData) png = Buffer.from(result.screenshotData, "base64");
  }
  if (png) return png;
  throw new Error(`Begin-frame capture did not return a screenshot for frame ${frame}.`);
}
