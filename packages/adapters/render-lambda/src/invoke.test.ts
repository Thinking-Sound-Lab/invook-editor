// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createProjectDocument } from "@invook/schema";
import { describe, expect, it } from "vitest";
import { createLambdaInvokerFrom, createLambdaRenderBackend } from "./index.js";

describe("render lambda client", () => {
  it("invokes the named function and does not open a socket", async () => {
    const names: string[] = [];
    const invoker = createLambdaInvokerFrom({
      async send(command) {
        const input = (command as { input?: { FunctionName?: string } }).input;
        names.push(input?.FunctionName ?? "");
        return { payload: JSON.stringify({ base64: Buffer.from([137, 80]).toString("base64") }) };
      },
    });
    const backend = createLambdaRenderBackend(invoker, "invook-render");
    const still = await backend.renderStill({
      document: createProjectDocument({ id: "prj" }),
      frame: 0,
      width: 2,
      scenes: [],
    });
    expect(names).toEqual(["invook-render"]);
    expect(still.bytes[0]).toBe(137);
  });
});
