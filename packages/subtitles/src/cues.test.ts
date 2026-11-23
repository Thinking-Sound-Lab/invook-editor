// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { cuesAtFrame, type CueStyle } from "./cues.js";

const style: CueStyle = {
  fontFamily: "Invook Inter",
  fontSize: 18,
  color: "#ffffff",
  background: "#000000",
  position: "bottom",
};

describe("cuesAtFrame", () => {
  it("returns burn-in cues that cover the frame", () => {
    const visible = cuesAtFrame(
      [
        {
          burnIn: true,
          style,
          cues: [
            { start: 0, end: 4, text: "Hello" },
            { start: 4, end: 8, text: "There" },
          ],
        },
        {
          burnIn: false,
          style,
          cues: [{ start: 0, end: 8, text: "Hidden" }],
        },
      ],
      4,
    );
    expect(visible.map((cue) => cue.text)).toEqual(["There"]);
  });
});
