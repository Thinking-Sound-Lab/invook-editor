// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createProjectDocument, readProjectDocument } from "./document.js";
import { frameRate, framesToSeconds, secondsToFrames } from "./time.js";

describe("project document", () => {
  it("stores settings and ignores a scene timeline", () => {
    const document = createProjectDocument({ id: "prj_1" });
    expect(document).toEqual({
      id: "prj_1",
      schemaVersion: 1,
      revision: 0,
      settings: {
        width: 1920,
        height: 1080,
        fps: { numerator: 30, denominator: 1 },
        background: "#000000",
      },
    });
    expect(
      readProjectDocument({
        ...document,
        tracks: [{ id: "trk_1", kind: "video", clips: [] }],
        scenes: [{ id: "scn_1" }],
        subtitleTracks: [],
      }),
    ).toEqual(document);
  });

  it("snaps seconds to whole frames at the project frame rate", () => {
    const fps = frameRate(30);
    expect(secondsToFrames(1, fps)).toBe(30);
    expect(secondsToFrames(1 / 30, fps)).toBe(1);
    expect(secondsToFrames(0.02, fps)).toBe(1);
    expect(framesToSeconds(45, fps)).toBe(1.5);
    expect(secondsToFrames(1, frameRate(24))).toBe(24);
  });

  it("rejects a frame rate outside the MVP set", () => {
    expect(() =>
      readProjectDocument({
        ...createProjectDocument({ id: "prj_1" }),
        settings: {
          width: 100,
          height: 100,
          fps: { numerator: 23, denominator: 1 },
          background: "#000",
        },
      }),
    ).toThrow(/frame rate/i);
  });

  it("rejects a document whose schema version is not 1", () => {
    const document = createProjectDocument({ id: "prj_1" });
    expect(() => readProjectDocument({ ...document, schemaVersion: 2 })).toThrow();
  });
});
