// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pngSize } from "./png.mjs";
import { HEIGHT, WIDTH, createStaticServer, launchChrome } from "./browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const stageHtml = await readFile(join(here, "stage.html"));

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1];
}

const scene = arg("--scene", "dom");
const mode = arg("--mode", "capture");
const frames = Number(arg("--frames", "16"));
const budgetMs = Number(arg("--budget-ms", "20000"));
const out = arg("--out", "");
const pngDir = arg("--png-dir", "");
const mp4 = arg("--mp4", "");
const threads = Number(arg("--threads", "4"));
const iterations = scene === "webgl-heavy" ? "800" : "8";
const beginFrame = arg("--begin-frame", "1") !== "0";

function ffmpegEncode(pngBuffers, destination) {
  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "image2pipe",
    "-framerate",
    "30",
    "-i",
    "pipe:0",
    "-an",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    "18",
    "-g",
    "30",
    "-keyint_min",
    "30",
    "-sc_threshold",
    "0",
    "-bf",
    "0",
    "-flags",
    "+cgop",
    "-x264-params",
    "open-gop=0:bframes=0:keyint=30:min-keyint=30:scenecut=0",
    "-threads",
    String(threads),
    "-movflags",
    "+faststart",
    destination,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["pipe", "ignore", "pipe"] });
    let error = "";
    child.stderr.on("data", (chunk) => {
      error += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(error || `ffmpeg exited ${code}`));
      }
    });
    for (const png of pngBuffers) {
      child.stdin.write(png);
    }
    child.stdin.end();
  });
}

async function encodeOnly() {
  const names = [];
  for (let index = 0; index < frames; index += 1) {
    names.push(join(pngDir, `frame-${String(index).padStart(4, "0")}.png`));
  }
  const pngs = [];
  for (const name of names) {
    pngs.push(await readFile(name));
  }
  const started = performance.now();
  await ffmpegEncode(pngs, mp4);
  const ms = performance.now() - started;
  const result = {
    mode: "encode",
    scene,
    frames: pngs.length,
    threads,
    ms,
    fps: pngs.length / (ms / 1000),
    preset: "veryfast",
    crf: 18,
    pixFmt: "yuv420p",
  };
  await emit(result);
}

async function capture() {
  const server = await createStaticServer(async (url, _request, response) => {
    if (url.pathname === "/" || url.pathname === "/stage.html") {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(stageHtml);
      return true;
    }
    return false;
  });
  const pageUrl = `${server.origin}/?scene=${scene}&iterations=${iterations}`;
  const browser = await launchChrome({ beginFrame });
  const frameTimes = [];
  const pngs = [];
  let seekInfo = null;
  let size = null;
  const monotonicStart = 1000;
  try {
    await browser.navigate(pageUrl);
    const warmupStarted = performance.now();
    await browser.evaluate("window.__invook.seek(0)");
    if (beginFrame) {
      await browser.beginFrameShot(monotonicStart);
    } else {
      await browser.screenshot();
    }
    const warmupMs = performance.now() - warmupStarted;
    const started = performance.now();
    let encoder = null;
    let encoderError = "";
    let encoderDone = null;
    if (mode === "pipeline") {
      encoderDone = new Promise((resolve, reject) => {
        const child = spawn(
          "ffmpeg",
          [
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "image2pipe",
            "-framerate",
            "30",
            "-i",
            "pipe:0",
            "-an",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-preset",
            "veryfast",
            "-crf",
            "18",
            "-g",
            "30",
            "-keyint_min",
            "30",
            "-sc_threshold",
            "0",
            "-bf",
            "0",
            "-flags",
            "+cgop",
            "-threads",
            String(threads),
            mp4,
          ],
          { stdio: ["pipe", "ignore", "pipe"] },
        );
        encoder = child;
        child.stderr.on("data", (chunk) => {
          encoderError += chunk.toString();
        });
        child.on("error", reject);
        child.on("close", (code) => {
          if (code === 0) {
            resolve();
          } else {
            reject(new Error(encoderError || `ffmpeg exited ${code}`));
          }
        });
      });
    }
    while (frameTimes.length < frames && performance.now() - started < budgetMs) {
      const index = frameTimes.length;
      const frameStarted = performance.now();
      const info = await browser.evaluate(`window.__invook.seek(${index})`);
      let png;
      if (beginFrame) {
        const shot = await browser.beginFrameShot(monotonicStart + (index + 1) * (1000 / 30));
        png = shot.png;
      } else {
        png = await browser.screenshot();
      }
      const ms = performance.now() - frameStarted;
      if (!size) {
        size = pngSize(png);
        seekInfo = info;
      }
      frameTimes.push({ index, ms, jsMs: info.jsMs });
      if (pngDir) {
        pngs.push(png);
      }
      if (encoder) {
        encoder.stdin.write(png);
      }
      if (frameTimes.length >= 4 && ms > 15000) {
        break;
      }
    }
    let flushMs = 0;
    if (encoder) {
      const flushStarted = performance.now();
      encoder.stdin.end();
      await encoderDone;
      flushMs = performance.now() - flushStarted;
    }
    const captureMs = frameTimes.reduce((sum, frame) => sum + frame.ms, 0);
    const wallMs = captureMs + flushMs;
    if (pngDir) {
      await mkdir(pngDir, { recursive: true });
      for (let index = 0; index < pngs.length; index += 1) {
        await writeFile(join(pngDir, `frame-${String(index).padStart(4, "0")}.png`), pngs[index]);
      }
    }
    const result = {
      mode,
      scene,
      iterations: scene.startsWith("webgl") ? Number(iterations) : undefined,
      beginFrame,
      browser: browser.browser,
      launchMs: browser.launchMs,
      warmupMs,
      frames: frameTimes.length,
      width: size?.width,
      height: size?.height,
      expectedWidth: WIDTH,
      expectedHeight: HEIGHT,
      captureMs,
      flushMs,
      wallMs,
      fps: frameTimes.length / (wallMs / 1000),
      captureFps: frameTimes.length / (captureMs / 1000),
      medianMs: median(frameTimes.map((frame) => frame.ms)),
      gl: seekInfo?.gl,
      virtualMsAtFrame0: seekInfo?.virtualMs,
      dateDeltaAtFrame0: seekInfo ? seekInfo.dateNow - seekInfo.wallOrigin : undefined,
      threads,
      preset: mode === "pipeline" ? "veryfast" : undefined,
    };
    if (size && (size.width !== WIDTH || size.height !== HEIGHT)) {
      result.sizeError = `screenshot is ${size.width}x${size.height}`;
    }
    await emit(result);
  } finally {
    await browser.close();
    server.close();
  }
}

function median(values) {
  if (values.length === 0) {
    return null;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

async function emit(result) {
  const text = JSON.stringify(result, null, 2);
  if (out) {
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, text);
  }
  console.log(text);
}

if (mode === "encode") {
  await encodeOnly();
} else {
  await capture();
}
