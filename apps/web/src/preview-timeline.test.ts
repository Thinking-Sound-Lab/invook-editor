// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { frameAtRatio, timelineView } from "./preview-timeline.js";

describe("view-only timeline", () => {
  it("names clips and turns a click into a frame", () => {
    const view = timelineView([
      {
        id: "titles",
        kind: "overlay",
        name: "Titles",
        clips: [
          { id: "title", type: "text", name: "Title", text: "Hello", start: 0, duration: 96 },
        ],
      },
    ]);
    expect(view.duration).toBe(96);
    expect(view.tracks[0]?.clips[0]?.name).toBe("Title");
    expect(frameAtRatio(view.duration, 0.5)).toBe(48);
    expect(Object.keys(view.tracks[0]?.clips[0] ?? {})).toEqual([
      "id",
      "name",
      "start",
      "duration",
    ]);
  });
});
