// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  audioPeaks,
  contactSheet,
  detectScenes,
  detectSilences,
  filmstrip,
  parseSceneTimes,
  parseSilences,
  peaksFromPcm,
  speechWavFile,
} from "./analysis.js";
import { createProcessFfmpegRunner } from "./runner.js";

const runner = createProcessFfmpegRunner();
let directory = "";
let video = "";

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "invook-analysis-"));
  video = join(directory, "talk.mp4");
  // Two shots (red then blue, cut at 3s) and a tone with a silent gap from 1.5s to 2.5s.
  const result = await runner.exec([
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:s=320x240:r=30:d=3",
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=320x240:r=30:d=3",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=6",
    "-filter_complex",
    "[0:v][1:v]concat=n=2:v=1:a=0[v];[2:a]volume=enable='between(t,1.5,2.5)':volume=0[a]",
    "-map",
    "[v]",
    "-map",
    "[a]",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    video,
  ]);
  if (result.code !== 0) {
    throw new Error(result.stderr);
  }
});

afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe("analysis", () => {
  it("finds the silent gap from the sound alone", async () => {
    const silences = await detectSilences(runner, { path: video, durationSeconds: 6 });
    expect(silences).toHaveLength(1);
    expect(silences[0]!.start).toBeGreaterThan(1.3);
    expect(silences[0]!.end).toBeLessThan(2.8);
  });

  it("finds the cut from red to blue", async () => {
    const cuts = await detectScenes(runner, { path: video });
    expect(cuts).toHaveLength(1);
    expect(cuts[0]).toBeGreaterThan(2.9);
    expect(cuts[0]).toBeLessThan(3.1);
  });

  it("tiles evenly spaced frames into one image", async () => {
    const sheet = await contactSheet(runner, {
      path: video,
      start: 0,
      end: 6,
      count: 6,
      columns: 3,
    });
    expect(sheet.times).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
    expect([...sheet.jpeg.slice(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("writes 16 kHz mono speech audio", async () => {
    const wav = await speechWavFile(runner, video);
    expect(new TextDecoder().decode(wav.slice(0, 4))).toBe("RIFF");
  });

  it("draws the silent gap as a dip in the waveform peaks", async () => {
    const peaks = await audioPeaks(runner, { path: video, perSecond: 10 });
    expect(peaks.length).toBeGreaterThanOrEqual(59);
    expect(peaks.length).toBeLessThanOrEqual(61);
    // lavfi's sine plays at an eighth of full scale, about 32 of 255.
    expect(peaks[5]!).toBeGreaterThan(20);
    expect(peaks[20]!).toBe(0);
    expect(peaks[40]!).toBeGreaterThan(20);
  });

  it("tiles a thumbnail every half second into one filmstrip", async () => {
    const strip = await filmstrip(runner, {
      path: video,
      durationSeconds: 6,
      width: 320,
      height: 240,
      tileHeight: 48,
    });
    expect(strip).toMatchObject({ columns: 13, tileWidth: 64, tileHeight: 48 });
    // Keyframes only: the first frame, and the shot change at 3 s.
    expect(strip.times[0]).toBe(0);
    expect(strip.times.every((time, index) => index === 0 || time > strip.times[index - 1]!)).toBe(
      true,
    );
    expect([...strip.jpeg.slice(0, 2)]).toEqual([0xff, 0xd8]);
  });

  it("takes the loudest sample in each slice", () => {
    const pcm = new Uint8Array(8);
    const view = new DataView(pcm.buffer);
    view.setInt16(0, 100, true);
    view.setInt16(2, -32768, true);
    view.setInt16(4, 0, true);
    view.setInt16(6, 16384, true);
    expect([...peaksFromPcm(pcm, 4, 2)]).toEqual([255, 128]);
  });

  it("reads silence and scene lines, closing a silence that runs to the end", () => {
    expect(
      parseSilences(
        "[silencedetect @ 0x1] silence_start: 0\n[silencedetect @ 0x1] silence_end: 0.8 | silence_duration: 0.8\n[silencedetect @ 0x1] silence_start: 9.5\n",
        10,
      ),
    ).toEqual([
      { start: 0, end: 0.8 },
      { start: 9.5, end: 10 },
    ]);
    expect(
      parseSceneTimes("[Parsed_showinfo_2 @ 0x1] n:   0 pts:  90000 pts_time:3.0 duration: 3000"),
    ).toEqual([3]);
  });
});
