// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { describeActivity, formatTimecode } from "./activity.js";
import type { DocumentOperation } from "./operations.js";

const fps = { numerator: 24, denominator: 1 };

describe("describeActivity", () => {
  it("names a title and where it sits", () => {
    const operation = {
      type: "addClip",
      trackId: "titles",
      clip: { type: "text", start: 96 },
    } as DocumentOperation;
    expect(describeActivity([operation], fps)).toBe("added a title at 0:04");
    expect(formatTimecode(96, fps)).toBe("0:04");
  });

  it("joins a batch into one sentence", () => {
    const operations = [
      { type: "updateClip", clip: { type: "text", start: 0 } },
      { type: "setSettings", settings: {} },
    ] as DocumentOperation[];
    expect(describeActivity(operations, fps)).toBe(
      "edited a title at 0:00; changed the project settings",
    );
  });
});
