// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { matchRest, operations } from "./registry.js";

describe("operation registry", () => {
  it("gives every phase-one tool one REST path and one CLI command", () => {
    const tools = new Set<string>();
    const paths = new Set<string>();
    for (const operation of operations) {
      expect(tools.has(operation.tool)).toBe(false);
      tools.add(operation.tool);
      const key = `${operation.rest.method} ${operation.rest.path}`;
      expect(paths.has(key)).toBe(false);
      paths.add(key);
      expect(operation.cli.length).toBeGreaterThan(0);
      expect(operation.input).toBeDefined();
      expect(operation.output).toBeDefined();
    }
    expect(tools.has("create_project")).toBe(true);
    expect(tools.has("create_upload")).toBe(true);
    expect(tools.has("trim")).toBe(true);
    expect(tools.has("drop_span")).toBe(true);
    expect(tools.has("export_cut")).toBe(true);
    expect(tools.has("edit_timeline")).toBe(false);
    expect(tools.has("render_frames")).toBe(false);
    expect(tools.has("transcribe")).toBe(false);
  });

  it("matches path parameters", () => {
    const matched = matchRest("POST", "/v1/assets/ast_1/trim");
    expect(matched?.operation.tool).toBe("trim");
    expect(matched?.params).toEqual({ assetId: "ast_1" });
  });
});
