// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { modelPlanFromEnv, planWithModel } from "./cut-model.js";

describe("cut model planner", () => {
  it("stays unset when no model API key is configured", () => {
    expect(modelPlanFromEnv({})).toBeNull();
    expect(modelPlanFromEnv({ INVOOK_MODEL_BASE_URL: "https://example.test/v1" })).toBeNull();
  });

  it("reads trim and export tool calls", async () => {
    const plan = modelPlanFromEnv(
      { INVOOK_MODEL_API_KEY: "test-key", INVOOK_MODEL_BASE_URL: "https://example.test/v1" },
      async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as { tools: { function: { name: string } }[] };
        expect(body.tools.map((tool) => tool.function.name)).toEqual([
          "trim",
          "drop_span",
          "export_cut",
        ]);
        return Response.json({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: { name: "trim", arguments: JSON.stringify({ start: 12, end: 18 }) },
                  },
                  { function: { name: "export_cut", arguments: "{}" } },
                ],
              },
            },
          ],
        });
      },
    );
    expect(plan).not.toBeNull();
    await expect(
      plan?.("cut 0:12 to 0:18", { words: [{ text: "hello", start: 0, end: 1 }] }),
    ).resolves.toEqual([{ tool: "trim", start: 12, end: 18 }, { tool: "export_cut" }]);
  });

  it("does not call the edit model when there is no transcript", async () => {
    let called = false;
    const plan = modelPlanFromEnv(
      { INVOOK_MODEL_API_KEY: "test-key", INVOOK_MODEL_BASE_URL: "https://example.test/v1" },
      async () => {
        called = true;
        return Response.json({});
      },
    );
    await expect(plan?.("cut 0:12 to 0:18", null)).resolves.toEqual([
      { tool: "trim", start: 12, end: 18 },
      { tool: "export_cut" },
    ]);
    await expect(plan?.("cut the part where I say we will circle back", null)).rejects.toThrow(
      /No transcript is available/,
    );
    expect(called).toBe(false);
  });

  it("sends the transcript to the edit model and keeps the same tools", async () => {
    let prompt = "";
    const plan = modelPlanFromEnv(
      { INVOOK_MODEL_API_KEY: "test-key", INVOOK_MODEL_BASE_URL: "https://example.test/v1" },
      async (_input, init) => {
        const body = JSON.parse(String(init?.body)) as {
          tools: { function: { name: string } }[];
          messages: { content: string }[];
        };
        expect(body.tools.map((tool) => tool.function.name)).toEqual([
          "trim",
          "drop_span",
          "export_cut",
        ]);
        prompt = body.messages.map((message) => message.content).join("\n");
        return Response.json({
          choices: [
            {
              message: {
                tool_calls: [
                  {
                    function: {
                      name: "drop_span",
                      arguments: JSON.stringify({ start: 1, end: 2.2 }),
                    },
                  },
                  { function: { name: "export_cut", arguments: "{}" } },
                ],
              },
            },
          ],
        });
      },
    );
    await expect(
      plan?.("cut the part where I say we will circle back", {
        words: [
          { text: "we", start: 1, end: 1.2 },
          { text: "will", start: 1.2, end: 1.45 },
          { text: "circle", start: 1.45, end: 1.9 },
          { text: "back", start: 1.9, end: 2.2 },
        ],
      }),
    ).resolves.toEqual([{ tool: "drop_span", start: 1, end: 2.2 }, { tool: "export_cut" }]);
    expect(prompt).toContain("[1.00-1.20] we");
    expect(prompt).toContain("[1.90-2.20] back");
    expect(prompt).not.toContain("test-key");
  });

  it("rejects a model reply that calls no tool", async () => {
    await expect(
      planWithModel("cut 0:12 to 0:18", {
        apiKey: "test-key",
        baseUrl: "https://example.test/v1",
        model: "test",
        transcript: { words: [{ text: "hello", start: 0, end: 1 }] },
        fetch: async () => Response.json({ choices: [{ message: { content: "ok" } }] }),
      }),
    ).rejects.toThrow(/cut tool/);
  });
});
