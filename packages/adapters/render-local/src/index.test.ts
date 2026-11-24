// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createProjectDocument } from "@invook/schema";
import { renderBackendContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import {
  adapterId,
  createSchematicStandInBackend,
  createDockerRenderBackend,
  dependsOn,
  packageId,
} from "./index.js";

describe("@invook/render-local", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/render-local");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
    expect(adapterId).toBe("render-local");
  });

  it("paints different frames and different scene text", async () => {
    const backend = createSchematicStandInBackend();
    await renderBackendContract(backend);
    const document = createProjectDocument({ id: "prj_local" });
    const hello = await backend.renderStill({
      document,
      frame: 1,
      width: 4,
      scenes: [{ id: "scn", files: [{ path: "scene.html", content: "Hello" }] }],
    });
    const goodbye = await backend.renderStill({
      document,
      frame: 1,
      width: 4,
      scenes: [{ id: "scn", files: [{ path: "scene.html", content: "Goodbye" }] }],
    });
    expect(hello.bytes.join(",")).not.toBe(goodbye.bytes.join(","));
  });

  it("sends a still request to the injected Docker command", async () => {
    const backend = createDockerRenderBackend({
      command: "renderer",
      spawn: async (_command, args, stdin) => {
        expect(args).toEqual(["still"]);
        expect(new TextDecoder().decode(stdin)).toContain("prj_local");
        return { code: 0, stdout: Uint8Array.from([137, 80, 78, 71]), stderr: "" };
      },
    });
    const still = await backend.renderStill({
      document: createProjectDocument({ id: "prj_local" }),
      frame: 0,
      width: 2,
      scenes: [],
    });
    expect(still.bytes[0]).toBe(137);
  });
});
