// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { RenderFunctionError, dependsOn, handler, packageId } from "./index.js";

describe("@invook/function-render", () => {
  it("identifies the package and its dependency", () => {
    expect(packageId).toBe("@invook/function-render");
    expect([...dependsOn]).toEqual(["@invook/renderer"]);
  });

  it("mixes audio when a document is supplied and still defers chunked assemble", async () => {
    await expect(handler({ kind: "audio" })).rejects.toBeInstanceOf(RenderFunctionError);
    await expect(handler({ kind: "audio" })).rejects.toThrow(/outputPath/);
    await expect(handler({ kind: "chunk" })).rejects.toThrow(/Milestone 5/);
    await expect(handler({ kind: "assemble" })).rejects.toThrow(/Milestone 5/);
    await expect(handler(undefined, undefined)).rejects.toThrow(/kind/);
  });
});
