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
    await expect(plan?.("cut 0:12 to 0:18")).resolves.toEqual([
      { tool: "trim", start: 12, end: 18 },
      { tool: "export_cut" },
    ]);
  });

  it("rejects a model reply that calls no tool", async () => {
    await expect(
      planWithModel("cut 0:12 to 0:18", {
        apiKey: "test-key",
        baseUrl: "https://example.test/v1",
        model: "test",
        fetch: async () => Response.json({ choices: [{ message: { content: "ok" } }] }),
      }),
    ).rejects.toThrow(/cut tool/);
  });
});
