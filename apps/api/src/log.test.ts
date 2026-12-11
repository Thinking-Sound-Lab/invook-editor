// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { errorFields, jsonLogger } from "./log.js";

describe("the log", () => {
  it("writes one JSON object per line, leaving out fields that are not set", () => {
    const lines: { level: string; line: unknown }[] = [];
    const logger = jsonLogger(
      (line, level) => lines.push({ level, line: JSON.parse(line) }),
      () => new Date("2026-12-10T13:26:13.059Z"),
    );
    logger.info("take.copy", { assetId: "ast_1", bytes: 525_079_012, ms: 4210, note: undefined });
    logger.error("prepare.failed", { projectId: "prj_1", event: "not this", ...errorFields("x") });
    expect(lines).toEqual([
      {
        level: "info",
        line: {
          time: "2026-12-10T13:26:13.059Z",
          level: "info",
          event: "take.copy",
          assetId: "ast_1",
          bytes: 525_079_012,
          ms: 4210,
        },
      },
      {
        level: "error",
        line: {
          time: "2026-12-10T13:26:13.059Z",
          level: "error",
          event: "prepare.failed",
          projectId: "prj_1",
          error: "x",
        },
      },
    ]);
  });

  it("keeps an error's message and stack", () => {
    const fields = errorFields(new Error("ffmpeg could not read that video."));
    expect(fields.error).toBe("ffmpeg could not read that video.");
    expect(String(fields.stack)).toContain("ffmpeg could not read that video.");
  });
});
