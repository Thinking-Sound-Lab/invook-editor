// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { applyCutPlan, planCut, type CutStep, type CutToolResult } from "./cut-harness.js";
import type { Transcript } from "./cut-words.js";

const circleBack: Transcript = {
  words: [
    { text: "Hello,", start: 0.2, end: 0.6 },
    { text: "we", start: 1, end: 1.2 },
    { text: "will", start: 1.2, end: 1.45 },
    { text: "circle", start: 1.45, end: 1.9 },
    { text: "back.", start: 1.9, end: 2.2 },
    { text: "tomorrow", start: 2.3, end: 2.8 },
  ],
};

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

  it("keeps a typed range when a transcript is also available", () => {
    expect(planCut("cut 0:12 to 0:18", circleBack)).toEqual([
      { tool: "trim", start: 12, end: 18 },
      { tool: "export_cut" },
    ]);
  });

  it("drops the spoken span for cut the part where I say", () => {
    expect(planCut("cut the part where I say we will circle back", circleBack)).toEqual([
      { tool: "drop_span", start: 1, end: 2.2 },
      { tool: "export_cut" },
    ]);
    expect(planCut('drop where I say "we will circle back"', circleBack)[0]).toEqual({
      tool: "drop_span",
      start: 1,
      end: 2.2,
    });
  });

  it("keeps the spoken span when the instruction says keep", () => {
    expect(planCut("keep the part where I say we will circle back", circleBack)[0]).toEqual({
      tool: "trim",
      start: 1,
      end: 2.2,
    });
  });

  it("keeps a spoken phrase that contains and", () => {
    const transcript: Transcript = {
      words: [
        { text: "cats", start: 3, end: 3.4 },
        { text: "and", start: 3.4, end: 3.6 },
        { text: "dogs", start: 3.6, end: 4.1 },
      ],
    };
    expect(planCut("keep where I say cats and dogs", transcript)).toEqual([
      { tool: "trim", start: 3, end: 4.1 },
      { tool: "export_cut" },
    ]);
  });

  it("does not read numbers inside a spoken phrase as a time range", () => {
    const transcript: Transcript = {
      words: [
        { text: "version", start: 5, end: 5.4 },
        { text: "4.1", start: 5.4, end: 5.9 },
        { text: "not", start: 5.9, end: 6.1 },
        { text: "4.2", start: 6.1, end: 6.6 },
      ],
    };
    expect(planCut("cut the part where I say version 4.1 not 4.2", transcript)).toEqual([
      { tool: "drop_span", start: 5, end: 6.6 },
      { tool: "export_cut" },
    ]);
  });

  it("asks for a time range when speech is named and no transcript exists", () => {
    expect(() => planCut("cut the part where I say we will circle back")).toThrow(
      /No transcript is available/,
    );
  });

  it("refuses words that are not in the transcript", () => {
    expect(() => planCut("cut the part where I say launch the product", circleBack)).toThrow(
      /not in the transcript/,
    );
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
