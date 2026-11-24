// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { applyCutPlan, planCut, type CutStep, type CutToolResult } from "./cut-harness.js";

describe("cut harness stand-in", () => {
  it("runs trim and export for cut 0:12 to 0:18", async () => {
    const steps = planCut("cut 0:12 to 0:18");
    expect(steps).toEqual([{ tool: "trim", start: 12, end: 18 }, { tool: "export_cut" }]);
    const seen: string[] = [];
    const result = await applyCutPlan(steps, "ast_source", (step, assetId) => {
      seen.push(`${step.tool}:${assetId}`);
      return Promise.resolve(nextAsset(step, assetId));
    });
    expect(seen).toEqual(["trim:ast_source", "export_cut:ast_trim"]);
    expect(result.assetId).toBe("ast_export");
    expect(result.mediaPath).toBe("/v1/assets/ast_export/media");
    expect(result.reply).toContain("Kept 0:12 to 0:18");
    expect(result.durationSeconds).toBe(6);
  });

  it("runs drop_span and export when the instruction removes a span", async () => {
    expect(planCut("drop 0:12 to 0:18")).toEqual([
      { tool: "drop_span", start: 12, end: 18 },
      { tool: "export_cut" },
    ]);
    expect(planCut("cut out 1:02 to 1:08")).toEqual([
      { tool: "drop_span", start: 62, end: 68 },
      { tool: "export_cut" },
    ]);
  });

  it("runs trim, then drop, then export from one instruction", () => {
    expect(planCut("trim 0:00 to 0:20 and drop 0:02 to 0:05")).toEqual([
      { tool: "trim", start: 0, end: 20 },
      { tool: "drop_span", start: 2, end: 5 },
      { tool: "export_cut" },
    ]);
  });

  it("refuses an instruction with no times", () => {
    expect(() => planCut("make it shorter")).toThrow(/cut 0:12 to 0:18/);
  });
});

function nextAsset(step: CutStep, assetId: string): CutToolResult {
  if (step.tool === "trim") {
    return { assetId: "ast_trim", durationSeconds: step.end - step.start, filename: "trim.mp4" };
  }
  if (step.tool === "drop_span") {
    return { assetId: "ast_join", durationSeconds: 4, filename: "join.mp4" };
  }
  return {
    assetId: "ast_export",
    durationSeconds: assetId === "ast_trim" ? 6 : 4,
    filename: "cut.mp4",
  };
}
