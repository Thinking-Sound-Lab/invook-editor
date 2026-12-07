// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { storyNote } from "./api";

describe("storyNote", () => {
  it("reads what the model made of the takes from the rough cut's reply", () => {
    expect(
      storyNote(
        [
          "Draft for s1 from word times, without retakes: keeps 4 spans, 0:12.0 of 0:20.0. Removed (source seconds):",
          '0.00-0.40 (0.40s) retake: "so today"',
          "What it says: How to make better coffee at home.",
          "Order: Moved the question to the front as the hook.",
          "The clips now play out of recorded order; get_timeline lists them.",
          "Saved revision 2.",
        ].join("\n"),
      ),
    ).toEqual({
      summary: "How to make better coffee at home.",
      order: "Moved the question to the front as the hook.",
      failure: null,
    });
  });

  it("says why the model did not read the takes, and is empty without one", () => {
    const failed = storyNote(
      "The language model did not read the story (rate limited), so no retakes were cut and the recorded order stays.",
    );
    expect(failed.failure).toMatch(/^The language model did not read the story/);
    expect(storyNote("Draft for s1 from the sound level (no word times): keeps 1 spans.")).toEqual({
      summary: null,
      order: null,
      failure: null,
    });
  });
});
