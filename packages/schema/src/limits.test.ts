// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { PHONE_VIDEO_BYTES, PHONE_VIDEO_SECONDS, phoneVideoLimitMessage } from "./limits.js";

describe("phone video limits", () => {
  it("names the limit a file crossed", () => {
    expect(phoneVideoLimitMessage({ sizeBytes: PHONE_VIDEO_BYTES })).toBeNull();
    expect(phoneVideoLimitMessage({ sizeBytes: PHONE_VIDEO_BYTES + 1 })).toBe(
      "This file is over 1 GB.",
    );
    expect(phoneVideoLimitMessage({ durationSeconds: PHONE_VIDEO_SECONDS })).toBeNull();
    expect(phoneVideoLimitMessage({ durationSeconds: PHONE_VIDEO_SECONDS + 0.1 })).toBe(
      "This video is longer than 15 minutes.",
    );
    expect(
      phoneVideoLimitMessage({
        sizeBytes: PHONE_VIDEO_BYTES + 1,
        durationSeconds: PHONE_VIDEO_SECONDS + 1,
      }),
    ).toBe("This file is over 1 GB and longer than 15 minutes.");
  });
});
