// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { availableParallelism, cpus, freemem, totalmem } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const resultsDir = join(root, "results");
const tmpDir = join(resultsDir, "tmp");

// Grade rule, fixed before the 1080p run.
// The plan's cost model (section 9.8) treats 3 captured frames per second on a
// 10 GB Lambda as the slow end of an acceptable band, and 10 as the fast end.
// AWS documents 1,769 MB as one vCPU and 10,240 MB as 6 vCPUs. This machine has
// 4 CPUs. An exponent below 0.2 means extra vCPUs are not credited.
const PASS_FPS = 3;
const TIMEOUT_FPS = 0.5;
const LAMBDA_VCPUS = 6;
const PRICE_PER_GB_SECOND = 0.0000133334;
const LAMBDA_GB = 10;
const SCENES = ["dom", "canvas", "webgl", "css", "webgl-heavy"];
const CORE_SETS = [
  { cores: 4, mask: "0-3" },
  { cores: 1, mask: "0" },
  { cores: 2, mask: "0,1" },
];

function fitPower(points) {
  const usable = points.filter((point) => point.fps > 0);
  const count = usable.length;
  let sx = 0;
  let sy = 0;
  let sxx = 0;
  let sxy = 0;
  for (const point of usable) {
    const x = Math.log(point.cores);
    const y = Math.log(point.fps);
    sx += x;
    sy += y;
    sxx += x * x;
    sxy += x * y;
  }
  const denom = count * sxx - sx * sx;
  const k = count < 2 || denom === 0 ? 0 : (count * sxy - sx * sy) / denom;
  const a = Math.exp((sy - k * sx) / count);
  return { k, a, at: (cores) => a * cores ** k };
}

function scale(points) {
  const fit = fitPower(points);
  const measured4 = points.find((point) => point.cores === 4)?.fps ?? null;
  const flat = fit.k < 0.2;
  const scaled = flat || measured4 === null ? measured4 : fit.at(LAMBDA_VCPUS);
  return {
    k: fit.k,
    measured4,
    scaled,
    method: flat
      ? "Exponent under 0.2, so the 4-core rate is used for a 6-vCPU Lambda. Extra vCPUs are not credited."
      : "Power-law fit from the measured core counts, evaluated at 6 vCPUs.",
  };
}

function spawnCapture(args, mask) {
  const command = mask
    ? ["taskset", "-c", mask, process.execPath, join(here, "capture.mjs"), ...args]
    : [process.execPath, join(here, "capture.mjs"), ...args];
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("close", (code) => {
      let parsed = null;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        parsed = null;
      }
      resolve({ code, parsed, stderr: stderr.slice(-2000), stdout: stdout.slice(-500) });
    });
  });
}

function gradeScene(scene, capturePoints, encodePoints, pipeline4) {
  const capture = scale(capturePoints);
  const encode = scale(encodePoints);
  const capture4 = capture.measured4;
  const encode4 = encode.measured4;
  const theoretical4 = Math.min(capture4 ?? 0, encode4 ?? 0);
  const overlapAgrees = pipeline4 === null || pipeline4 >= theoretical4 * 0.85;
  let graded;
  let basis;
  if (!overlapAgrees) {
    const bottleneck = capture4 <= encode4 ? capture : encode;
    graded =
      bottleneck.k < 0.2 ? pipeline4 : pipeline4 * (LAMBDA_VCPUS / 4) ** bottleneck.k;
    basis =
      "Measured 4-core pipeline was more than 15% slower than min(capture, encode), so the grade uses that measured pipeline scaled with the bottleneck exponent.";
  } else {
    graded = Math.min(capture.scaled ?? 0, encode.scaled ?? 0);
    basis =
      "min(scaled capture fps, scaled encode fps). Frames are piped, so the slower stage sets the rate. The 4-core pipeline measurement agreed.";
  }
  const pass = graded >= PASS_FPS;
  const finishesChunk = graded >= TIMEOUT_FPS;
  const captureCost = ((1800 / graded) * LAMBDA_GB * PRICE_PER_GB_SECOND);
  const wallSeconds = (2 * 250) / graded;
  return {
    scene,
    capture,
    encode,
    pipeline4,
    gradedFps: graded,
    pass,
    finishes300FrameChunk: finishesChunk,
    basis,
    captureCostPerVideoMinuteUsd: captureCost,
    wallClockSecondsFor10MinuteVideo: wallSeconds,
    threshold: `Pass if graded pipeline fps >= ${PASS_FPS}, the slow end of the plan's 3–10 fps band. Below ${TIMEOUT_FPS} a 300-frame chunk exceeds the 10-minute Lambda timeout.`,
  };
}

const machine = {
  cpuModel: cpus()[0]?.model,
  cores: availableParallelism(),
  mhz: cpus()[0]?.speed,
  memTotalBytes: totalmem(),
  memAvailableBytes: freemem(),
  gpu: false,
  gpuNote: "No NVIDIA driver and no /dev/dri. GPU rates were not measured and are not estimated.",
  arch: process.arch,
  lambdaVcpus: LAMBDA_VCPUS,
  lambdaMemoryMb: 10240,
  lambdaVcpuSource:
    "AWS Lambda documentation: 1,769 MB is one vCPU, and 10,240 MB provides 6 vCPUs.",
};

await mkdir(tmpDir, { recursive: true });
const scenes = {};
for (const scene of SCENES) {
  const capturePoints = [];
  const encodePoints = [];
  let pngDir = "";
  let frameCount = 0;
  for (const set of CORE_SETS) {
    const out = join(tmpDir, `${scene}-c${set.cores}.json`);
    const dir = join(tmpDir, `${scene}-c${set.cores}`);
    const budget = scene === "css" || scene === "webgl-heavy" ? "45000" : "20000";
    const args = [
      "--scene",
      scene,
      "--mode",
      "capture",
      "--frames",
      "12",
      "--budget-ms",
      budget,
      "--threads",
      String(set.cores),
      "--out",
      out,
    ];
    if (set.cores === 4) {
      pngDir = dir;
      args.push("--png-dir", dir);
    }
    process.stderr.write(`capture ${scene} cores=${set.cores}\n`);
    const run = await spawnCapture(args, set.mask);
    if (!run.parsed) {
      capturePoints.push({ cores: set.cores, fps: 0, error: run.stderr || run.stdout, code: run.code });
      if (set.cores === 4) {
        break;
      }
      continue;
    }
    capturePoints.push({ cores: set.cores, fps: run.parsed.captureFps, detail: run.parsed });
    frameCount = run.parsed.frames;
  }
  if (pngDir && frameCount > 0) {
    for (const set of CORE_SETS) {
      const mp4 = join(tmpDir, `${scene}-enc-c${set.cores}.mp4`);
      const out = join(tmpDir, `${scene}-enc-c${set.cores}.json`);
      process.stderr.write(`encode ${scene} cores=${set.cores}\n`);
      const run = await spawnCapture(
        [
          "--scene",
          scene,
          "--mode",
          "encode",
          "--frames",
          String(frameCount),
          "--threads",
          String(set.cores),
          "--png-dir",
          pngDir,
          "--mp4",
          mp4,
          "--out",
          out,
        ],
        set.mask,
      );
      encodePoints.push(
        run.parsed
          ? { cores: set.cores, fps: run.parsed.fps, detail: run.parsed }
          : { cores: set.cores, fps: 0, error: run.stderr || run.stdout },
      );
    }
  }
  let pipeline4 = null;
  if (frameCount > 0) {
    const out = join(tmpDir, `${scene}-pipe.json`);
    const mp4 = join(tmpDir, `${scene}-pipe.mp4`);
    process.stderr.write(`pipeline ${scene}\n`);
    const run = await spawnCapture(
      [
        "--scene",
        scene,
        "--mode",
        "pipeline",
        "--frames",
        String(Math.min(frameCount, 8)),
        "--budget-ms",
        scene === "css" || scene === "webgl-heavy" ? "45000" : "20000",
        "--threads",
        "4",
        "--mp4",
        mp4,
        "--out",
        out,
      ],
      "0-3",
    );
    pipeline4 = run.parsed ? run.parsed.fps : null;
    if (!run.parsed) {
      pipeline4 = null;
      scenes[scene] = { error: run.stderr || run.stdout, capturePoints, encodePoints };
      continue;
    }
  }
  scenes[scene] = gradeScene(scene, capturePoints, encodePoints, pipeline4);
  await writeFile(join(resultsDir, "speed-partial.json"), JSON.stringify({ machine, scenes }, null, 2));
}

const speed = { machine, passFps: PASS_FPS, timeoutFps: TIMEOUT_FPS, scenes };
await mkdir(resultsDir, { recursive: true });
await writeFile(join(resultsDir, "speed.json"), JSON.stringify(speed, null, 2));
process.stderr.write("speed matrix done\n");
console.log(JSON.stringify(speed, null, 2));
