// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  EXTRACTED_AUDIO_RATE,
  PROXY_MAX_HEIGHT,
  audioExtractArguments,
  proxyGop,
  proxyPictureHeight,
  sequenceProxyArguments,
  stackedAlphaFilter,
  videoProxyArguments,
} from "./proxy.js";

describe("preview proxies", () => {
  it("caps the picture at 720 and keys a frame about every half second", () => {
    expect(PROXY_MAX_HEIGHT).toBe(720);
    expect(proxyPictureHeight(1080)).toBe(720);
    expect(proxyPictureHeight(181)).toBe(180);
    expect(proxyPictureHeight(3)).toBe(2);
    expect(proxyGop(24)).toBe(12);
    expect(proxyGop(25)).toBe(13);
    expect(proxyGop(30)).toBe(15);
  });

  it("builds a silent constant-frame-rate proxy and a 48 kHz extract", () => {
    const video = videoProxyArguments({
      inputPath: "in.mp4",
      outputPath: "proxy.mp4",
      fps: 24,
      pictureHeight: 180,
      stackedAlpha: false,
    });
    expect(video).toContain("-an");
    expect(video).toContain("libx264");
    expect(video).toContain("cfr");
    expect(video.join(" ")).toContain("scale=-2:180");
    const sequence = sequenceProxyArguments({
      pattern: "frames/%06d.png",
      outputPath: "proxy.mp4",
      fps: 24,
      pictureHeight: 180,
      stackedAlpha: true,
    });
    expect(sequence).toContain("-start_number");
    expect(sequence).toContain("1");
    expect(sequence).toContain(stackedAlphaFilter(180));
    expect(stackedAlphaFilter(180)).toContain("vstack");
    expect(stackedAlphaFilter(180)).toContain("alphaextract");
    const audio = audioExtractArguments("in.mp4", "audio.m4a");
    expect(audio).toContain(String(EXTRACTED_AUDIO_RATE));
    expect(audio).toContain("aac");
  });
});
