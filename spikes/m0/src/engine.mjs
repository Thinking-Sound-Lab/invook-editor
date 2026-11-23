// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng, pngSize } from "./png.mjs";
import { HEIGHT, WIDTH, createStaticServer, launchChrome } from "./browser.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const stageHtml = await readFile(join(here, "stage.html"));
const outPath = process.argv.includes("--out")
  ? process.argv[process.argv.indexOf("--out") + 1]
  : join(here, "..", "results", "engine.json");

const CLIP_W = 640;
const CLIP_H = 360;
const CLIP_FRAMES = 30;

function sha(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function runFile(command, args, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"] });
    const stdout = [];
    const stderr = [];
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      const out = Buffer.concat(stdout);
      const err = Buffer.concat(stderr).toString();
      if (code === 0) {
        resolve(out);
      } else {
        reject(new Error(`${command} ${args.join(" ")}\n${err}`));
      }
    });
    if (input) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

async function decodePng(png) {
  const size = pngSize(png);
  const raw = await runFile(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
    png,
  );
  return { ...size, raw };
}

function pixel(raw, width, x, y) {
  const index = (y * width + x) * 4;
  return [raw[index], raw[index + 1], raw[index + 2], raw[index + 3]];
}

function maxDelta(a, b) {
  return Math.max(...a.map((value, index) => Math.abs(value - b[index])));
}

function fillRect(rgba, width, x, y, w, h, color) {
  for (let row = y; row < y + h; row += 1) {
    for (let col = x; col < x + w; col += 1) {
      const index = (row * width + col) * 4;
      rgba[index] = color[0];
      rgba[index + 1] = color[1];
      rgba[index + 2] = color[2];
      rgba[index + 3] = color[3];
    }
  }
}

function meanRegion(raw, width, x, y, w, h) {
  let r = 0;
  let g = 0;
  let b = 0;
  const count = w * h;
  for (let row = y; row < y + h; row += 1) {
    for (let col = x; col < x + w; col += 1) {
      const index = (row * width + col) * 4;
      r += raw[index];
      g += raw[index + 1];
      b += raw[index + 2];
    }
  }
  return [r / count, g / count, b / count];
}

function palette(count) {
  const colors = [];
  for (let index = 0; index < count; index += 1) {
    colors.push([(index * 67) % 256, (index * 41 + 80) % 256, (index * 23 + 160) % 256]);
  }
  return colors;
}

function paintClipFrame(index, colors) {
  const rgba = Buffer.alloc(CLIP_W * CLIP_H * 4);
  const color = colors[index];
  fillRect(rgba, CLIP_W, 0, 0, CLIP_W, CLIP_H, [color[0], color[1], color[2], 255]);
  for (let bit = 0; bit < 8; bit += 1) {
    const on = (index >> bit) & 1;
    fillRect(rgba, CLIP_W, 16 + bit * 72, 16, 56, 56, on ? [255, 255, 255, 255] : [0, 0, 0, 255]);
  }
  return rgba;
}

function readBits(raw, width) {
  let value = 0;
  const samples = [];
  for (let bit = 0; bit < 8; bit += 1) {
    const mean = meanRegion(raw, width, 16 + bit * 72 + 12, 28, 32, 32);
    const level = (mean[0] + mean[1] + mean[2]) / 3;
    samples.push(Math.round(level));
    if (level > 180) {
      value |= 1 << bit;
    }
  }
  return { value, samples };
}

async function buildClip(dir) {
  const colors = palette(CLIP_FRAMES);
  const frames = [];
  for (let index = 0; index < CLIP_FRAMES; index += 1) {
    frames.push(paintClipFrame(index, colors));
  }
  const raw = Buffer.concat(frames);
  const clip = join(dir, "clip.mp4");
  await runFile(
    "ffmpeg",
    [
      "-y",
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-s",
      `${CLIP_W}x${CLIP_H}`,
      "-r",
      "30",
      "-i",
      "pipe:0",
      "-an",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "15",
      "-keyint_min",
      "15",
      "-bf",
      "0",
      "-flags",
      "+cgop",
      "-x264-params",
      "open-gop=0:bframes=0:keyint=15:min-keyint=15:scenecut=0",
      clip,
    ],
    raw,
  );
  const decoded = await runFile(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-i", clip, "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
  );
  const frameBytes = CLIP_W * CLIP_H * 4;
  const sequential = [];
  for (let index = 0; index < CLIP_FRAMES; index += 1) {
    sequential.push(decoded.subarray(index * frameBytes, (index + 1) * frameBytes));
  }
  return { clip, colors, sequential, frameBytes };
}

async function extractSelect(clip, index) {
  return runFile("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    clip,
    "-vf",
    `select=eq(n\\,${index})`,
    "-vframes",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "pipe:1",
  ]);
}

async function extractFastSeek(clip, index) {
  const seconds = (index / 30).toFixed(6);
  return runFile("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-ss",
    seconds,
    "-i",
    clip,
    "-frames:v",
    "1",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "pipe:1",
  ]);
}

function nearestFrame(raw, sequential) {
  const mean = meanRegion(raw, CLIP_W, 200, 140, 200, 120);
  let best = 0;
  let bestDistance = Infinity;
  const distances = [];
  for (let index = 0; index < sequential.length; index += 1) {
    const other = meanRegion(sequential[index], CLIP_W, 200, 140, 200, 120);
    const distance = Math.hypot(mean[0] - other[0], mean[1] - other[1], mean[2] - other[2]);
    distances.push(distance);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  }
  const sorted = [...distances].sort((a, b) => a - b);
  return { index: best, distance: bestDistance, second: sorted[1] };
}

async function captureScene(browser, origin, scene, frames, extra = "") {
  await browser.navigate(`${origin}/?scene=${scene}${extra}`);
  await browser.evaluate(`window.__invook.seek(${frames[0] ?? 0})`);
  await browser.beginFrameShot(0);
  const shots = [];
  for (const frame of frames) {
    const info = await browser.evaluate(`window.__invook.seek(${frame})`);
    const shot = await browser.beginFrameShot(0);
    const decoded = await decodePng(shot.png);
    shots.push({ frame, info, png: shot.png, ...decoded, hash: sha(decoded.raw) });
  }
  return shots;
}

function compareShots(left, right) {
  const rows = [];
  for (const shot of left) {
    const other = right.find((item) => item.frame === shot.frame);
    let max = 0;
    const length = Math.min(shot.raw.length, other.raw.length);
    for (let index = 0; index < length; index += 1) {
      max = Math.max(max, Math.abs(shot.raw[index] - other.raw[index]));
    }
    rows.push({ frame: shot.frame, maxDelta: max, sameHash: shot.hash === other.hash });
  }
  return rows;
}

async function encodeSegment(pngs, destination, gop) {
  await runFile(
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
      String(gop),
      "-keyint_min",
      String(gop),
      "-sc_threshold",
      "0",
      "-bf",
      "0",
      "-flags",
      "+cgop",
      "-x264-params",
      `open-gop=0:bframes=0:keyint=${gop}:min-keyint=${gop}:scenecut=0`,
      "-video_track_timescale",
      "30000",
      destination,
    ],
    Buffer.concat(pngs),
  );
}

async function decodeVideo(file) {
  const probe = JSON.parse(
    (
      await runFile("ffprobe", [
        "-v",
        "error",
        "-count_frames",
        "-select_streams",
        "v:0",
        "-show_entries",
        "stream=nb_read_frames,codec_name,width,height",
        "-of",
        "json",
        file,
      ])
    ).toString(),
  );
  const raw = await runFile("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-i",
    file,
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "pipe:1",
  ]);
  return { probe: probe.streams[0], raw };
}

function splitFrames(raw, width, height) {
  const bytes = width * height * 4;
  const frames = [];
  for (let offset = 0; offset + bytes <= raw.length; offset += bytes) {
    frames.push(raw.subarray(offset, offset + bytes));
  }
  return frames;
}

function rawDelta(a, b) {
  let max = 0;
  let changed = 0;
  for (let index = 0; index < a.length; index += 1) {
    const delta = Math.abs(a[index] - b[index]);
    if (delta) {
      changed += 1;
    }
    max = Math.max(max, delta);
  }
  return { max, changedBytes: changed };
}

const result = { testedAt: new Date().toISOString() };
let stitchPngs = [];
const work = await mkdtemp(join(tmpdir(), "invook-m0-engine-"));

const overlay = Buffer.alloc(200 * 200 * 4);
fillRect(overlay, 200, 0, 0, 100, 100, [255, 0, 0, 255]);
fillRect(overlay, 200, 100, 0, 100, 100, [255, 255, 255, 128]);
fillRect(overlay, 200, 0, 100, 100, 100, [0, 0, 0, 0]);
fillRect(overlay, 200, 100, 100, 100, 100, [0, 0, 0, 128]);
const overlayPng = encodePng(200, 200, overlay);

const clip = await buildClip(work);
const seekIndexes = [0, 1, 15, 29];
const seekRows = [];
for (const index of seekIndexes) {
  const accurate = await extractSelect(clip.clip, index);
  const fast = await extractFastSeek(clip.clip, index);
  seekRows.push({
    index,
    select: nearestFrame(accurate, clip.sequential),
    selectBits: readBits(accurate, CLIP_W),
    fastSeek: nearestFrame(fast, clip.sequential),
    fastSeekBits: readBits(fast, CLIP_W),
  });
}
result.videoSeek = {
  clip: `${CLIP_W}x${CLIP_H}`,
  frames: CLIP_FRAMES,
  codec: "libx264 yuv420p closed GOP",
  rows: seekRows,
  selectExact: seekRows.every((row) => row.select.index === row.index && row.selectBits.value === row.index),
  fastSeekExact: seekRows.every((row) => row.fastSeek.index === row.index && row.fastSeekBits.value === row.index),
};

const jpegCache = new Map();
async function frameResponse(index, format) {
  const raw = Buffer.from(clip.sequential[index]);
  if (format === "jpeg") {
    if (!jpegCache.has(index)) {
      const jpeg = await runFile(
        "ffmpeg",
        [
          "-hide_banner",
          "-loglevel",
          "error",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgba",
          "-s",
          `${CLIP_W}x${CLIP_H}`,
          "-i",
          "pipe:0",
          "-frames:v",
          "1",
          "-q:v",
          "2",
          "-f",
          "image2pipe",
          "-vcodec",
          "mjpeg",
          "pipe:1",
        ],
        raw,
      );
      jpegCache.set(index, jpeg);
    }
    return { body: jpegCache.get(index), type: "image/jpeg" };
  }
  return { body: raw, type: "application/octet-stream" };
}

const server = await createStaticServer(async (url, _request, response) => {
  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(stageHtml);
    return true;
  }
  if (url.pathname === "/fixture/overlay.png") {
    response.writeHead(200, { "content-type": "image/png" });
    response.end(overlayPng);
    return true;
  }
  const match = url.pathname.match(/^\/media\/frame\/(\d+)$/);
  if (match) {
    const index = Number(match[1]);
    const format = url.searchParams.get("format") || "raw";
    const payload = await frameResponse(index, format);
    response.writeHead(200, {
      "content-type": payload.type,
      "x-width": String(CLIP_W),
      "x-height": String(CLIP_H),
    });
    response.end(payload.body);
    return true;
  }
  return false;
});

const browser = await launchChrome({ beginFrame: true });
try {
  const ordered = await captureScene(browser, server.origin, "pure", [0, 5, 10, 15, 20, 30]);
  const shuffled = await captureScene(browser, server.origin, "pure", [30, 0, 20, 10, 5, 15]);
  const orderCompare = compareShots(ordered, shuffled);
  const clock = ordered.find((shot) => shot.frame === 30).info;
  const clock0 = ordered.find((shot) => shot.frame === 0).info;
  const frame0 = ordered.find((shot) => shot.frame === 0);
  const frame10 = ordered.find((shot) => shot.frame === 10);
  result.seekOrder = {
    scene: "pure DOM, CSS animation, WAAPI, canvas, clock shim",
    frames: orderCompare,
    maxDelta: Math.max(...orderCompare.map((row) => row.maxDelta)),
    pass: orderCompare.every((row) => row.maxDelta === 0),
    domMoved: maxDelta(pixel(frame0.raw, WIDTH, 50, 50), pixel(frame10.raw, WIDTH, 50, 50)) > 0,
    clock: {
      frame0VirtualMs: clock0.virtualMs,
      frame30VirtualMs: clock.virtualMs,
      frame30DateDelta: clock.dateNow - clock.wallOrigin,
      frame30PerformanceDelta: clock.performanceNow - clock.perfOrigin,
      rafMatchesPerformanceNow: clock.rafTime === clock.performanceNow,
    },
  };

  const stateA = await captureScene(browser, server.origin, "stateful", [0, 5, 10, 15]);
  const stateB = await captureScene(browser, server.origin, "stateful", [15, 0, 10, 5]);
  const stateCompare = compareShots(stateA, stateB);
  result.statefulControl = {
    maxDelta: Math.max(...stateCompare.map((row) => row.maxDelta)),
    frames: stateCompare,
    pass: stateCompare.some((row) => row.maxDelta > 0),
    note: "A counter incremented on every seek must differ across seek orders. This checks that the comparison can see impurity.",
  };

  const alphaShots = await captureScene(browser, server.origin, "alpha", [0]);
  const alpha = alphaShots[0];
  const background = [34, 68, 170];
  function expect(src, alphaByte) {
    const coverage = alphaByte / 255;
    return src.map((channel, index) => Math.round(channel * coverage + background[index] * (1 - coverage)));
  }
  const samples = [
    { name: "opaque-red", at: [130, 130], expected: [255, 0, 0] },
    { name: "white-50", at: [230, 130], expected: expect([255, 255, 255], 128) },
    { name: "clear", at: [130, 230], expected: background },
    { name: "black-50", at: [230, 230], expected: expect([0, 0, 0], 128) },
  ].map((sample) => {
    const actual = pixel(alpha.raw, WIDTH, sample.at[0], sample.at[1]).slice(0, 3);
    return { ...sample, actual, maxDelta: maxDelta(actual, sample.expected) };
  });
  result.alpha = {
    samples,
    maxDelta: Math.max(...samples.map((sample) => sample.maxDelta)),
    pass: samples.every((sample) => sample.maxDelta <= 1),
    threshold: "max channel error <= 1 against sRGB source-over",
  };

  const videoRows = [];
  for (const format of ["raw", "jpeg"]) {
    for (const frame of [0, 29, 15, 3]) {
      await browser.navigate(`${server.origin}/?scene=video&format=${format}`);
      const info = await browser.evaluate(`window.__invook.seek(${frame})`);
      const shot = await browser.beginFrameShot(0);
      const decoded = await decodePng(shot.png);
      const crop = Buffer.alloc(CLIP_W * CLIP_H * 4);
      for (let y = 0; y < CLIP_H; y += 1) {
        decoded.raw.copy(crop, y * CLIP_W * 4, (y * WIDTH + 0) * 4, (y * WIDTH + CLIP_W) * 4);
      }
      const identity = nearestFrame(crop, clip.sequential);
      const flat = meanRegion(crop, CLIP_W, 200, 140, 200, 120);
      const reference = meanRegion(clip.sequential[frame], CLIP_W, 200, 140, 200, 120);
      videoRows.push({
        format,
        frame,
        identity: identity.index,
        distance: identity.distance,
        second: identity.second,
        flatMaxDelta: Math.max(
          Math.abs(flat[0] - reference[0]),
          Math.abs(flat[1] - reference[1]),
          Math.abs(flat[2] - reference[2]),
        ),
        jsMs: info.jsMs,
      });
    }
  }
  result.videoComposite = {
    rows: videoRows,
    rawPass: videoRows.filter((row) => row.format === "raw").every((row) => row.identity === row.frame),
    jpegPass: videoRows.filter((row) => row.format === "jpeg").every((row) => row.identity === row.frame),
    jpegFlatMax: Math.max(...videoRows.filter((row) => row.format === "jpeg").map((row) => row.flatMaxDelta)),
    rawFlatMax: Math.max(...videoRows.filter((row) => row.format === "raw").map((row) => row.flatMaxDelta)),
  };

  const purePngs = [];
  await browser.navigate(`${server.origin}/?scene=pure`);
  for (let frame = 0; frame < 16; frame += 1) {
    await browser.evaluate(`window.__invook.seek(${frame})`);
    const shot = await browser.beginFrameShot(0);
    purePngs.push(shot.png);
  }
  stitchPngs = purePngs;
  result.purePngCount = purePngs.length;

  const screenshotBrowserNote = {};
  await browser.close();
  const fallback = await launchChrome({ beginFrame: false });
  try {
    await fallback.navigate(`${server.origin}/?scene=pure`);
    const info = await fallback.evaluate("window.__invook.seek(10)");
    const png = await fallback.screenshot();
    const decoded = await decodePng(png);
    const begin = ordered.find((shot) => shot.frame === 10);
    screenshotBrowserNote.browser = fallback.browser;
    screenshotBrowserNote.launchMs = fallback.launchMs;
    screenshotBrowserNote.size = pngSize(png);
    screenshotBrowserNote.maxDeltaVersusBeginFrame = rawDelta(decoded.raw, begin.raw).max;
    screenshotBrowserNote.clockDelta = info.dateNow - info.wallOrigin;
    screenshotBrowserNote.virtualMs = info.virtualMs;
  } finally {
    await fallback.close();
  }
  result.screenshotFallback = screenshotBrowserNote;
} finally {
  server.close();
}

const processA = await launchChrome({ beginFrame: true });
const server2 = await createStaticServer(async (url, _request, response) => {
  if (url.pathname === "/") {
    response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    response.end(stageHtml);
    return true;
  }
  return false;
});
let hashesA = [];
try {
  const shots = await captureScene(processA, server2.origin, "pure", [0, 10, 20]);
  hashesA = shots;
} finally {
  await processA.close();
}
const processB = await launchChrome({ beginFrame: true });
try {
  const shots = await captureScene(processB, server2.origin, "pure", [20, 0, 10]);
  result.crossProcess = {
    frames: compareShots(hashesA, shots),
    maxDelta: Math.max(...compareShots(hashesA, shots).map((row) => row.maxDelta)),
  };
  result.crossProcess.pass = result.crossProcess.maxDelta === 0;
} finally {
  await processB.close();
  server2.close();
}

const chunkDir = join(work, "chunks");
await mkdir(chunkDir, { recursive: true });
const chunk0 = join(chunkDir, "chunk0.mp4");
const chunk1 = join(chunkDir, "chunk1.mp4");
const stitched = join(chunkDir, "stitched.mp4");
await encodeSegment(stitchPngs.slice(0, 8), chunk0, 8);
await encodeSegment(stitchPngs.slice(8), chunk1, 8);
const list = join(chunkDir, "list.txt");
await writeFile(list, `ffconcat version 1.0\nfile '${chunk0}'\nfile '${chunk1}'\n`);
await runFile("ffmpeg", [
  "-y",
  "-hide_banner",
  "-loglevel",
  "error",
  "-f",
  "concat",
  "-safe",
  "0",
  "-i",
  list,
  "-c",
  "copy",
  "-movflags",
  "+faststart",
  stitched,
]);
const decodedChunks = [
  splitFrames((await decodeVideo(chunk0)).raw, WIDTH, HEIGHT),
  splitFrames((await decodeVideo(chunk1)).raw, WIDTH, HEIGHT),
];
const stitchedVideo = await decodeVideo(stitched);
const stitchedFrames = splitFrames(stitchedVideo.raw, WIDTH, HEIGHT);
const boundary = [];
for (let index = 0; index < stitchedFrames.length; index += 1) {
  const source = index < 8 ? decodedChunks[0][index] : decodedChunks[1][index - 8];
  boundary.push({ index, ...rawDelta(stitchedFrames[index], source) });
}
result.stitch = {
  frames: stitchedFrames.length,
  probe: stitchedVideo.probe,
  perFrameMaxDeltaVersusIndependentDecode: boundary,
  maxDelta: boundary.length ? Math.max(...boundary.map((row) => row.max)) : null,
  pass:
    stitchedFrames.length === 16 &&
    boundary.every((row) => row.max === 0) &&
    boundary[7] &&
    rawDelta(stitchedFrames[7], stitchedFrames[8]).max > 0,
};

const big = Buffer.alloc(WIDTH * HEIGHT * 4);
fillRect(big, WIDTH, 0, 0, WIDTH, HEIGHT, [40, 90, 200, 255]);
fillRect(big, WIDTH, 100, 100, 400, 400, [240, 240, 240, 255]);
const bigStarted = performance.now();
const bigJpeg = await runFile(
  "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "rawvideo",
    "-pix_fmt",
    "rgba",
    "-s",
    `${WIDTH}x${HEIGHT}`,
    "-i",
    "pipe:0",
    "-frames:v",
    "1",
    "-q:v",
    "2",
    "-f",
    "image2pipe",
    "-vcodec",
    "mjpeg",
    "pipe:1",
  ],
  big,
);
const jpegMs = performance.now() - bigStarted;
const bigPng = encodePng(WIDTH, HEIGHT, big);
const jpegBack = await runFile(
  "ffmpeg",
  ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
  bigJpeg,
);
let transportMax = 0;
let transportSum = 0;
const channels = WIDTH * HEIGHT * 3;
for (let pixelIndex = 0; pixelIndex < WIDTH * HEIGHT; pixelIndex += 1) {
  for (let channel = 0; channel < 3; channel += 1) {
    const delta = Math.abs(big[pixelIndex * 4 + channel] - jpegBack[pixelIndex * 4 + channel]);
    transportMax = Math.max(transportMax, delta);
    transportSum += delta;
  }
}
result.transport = {
  width: WIDTH,
  height: HEIGHT,
  rawBytes: big.length,
  pngBytes: bigPng.length,
  jpegQ2Bytes: bigJpeg.length,
  jpegEncodeMs: jpegMs,
  jpegFlatMaxChannelDelta: transportMax,
  jpegMeanChannelDelta: transportSum / channels,
  choiceRule: "Opaque video uses JPEG q=2 only if the flat-region max channel error in the browser test is <= 2 and identity is exact. Otherwise raw RGBA. Alpha never uses JPEG.",
  jpegWithin2: result.videoComposite.jpegFlatMax <= 2 && result.videoComposite.jpegPass,
  chosen: result.videoComposite.jpegFlatMax <= 2 && result.videoComposite.jpegPass ? "jpeg-q2" : "raw-rgba",
};

function shotStats(target) {
  const log = target?.frameLog ?? [];
  return { shots: log.length, retried: log.filter((shot) => shot.attempts > 1).length };
}
result.beginFrame = {
  primary: shotStats(browser),
  processA: shotStats(processA),
  processB: shotStats(processB),
  note: "frameTimeTicks only increases for the life of one browser. A beginFrame with no damage is retried at the next interval and is not a measured frame until a screenshot comes back.",
};

await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
