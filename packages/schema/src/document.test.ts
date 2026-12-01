// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createProjectDocument, projectDocumentSchema } from "./document.js";

describe("project document", () => {
  it("stores settings and ignores a scene timeline", () => {
    const document = createProjectDocument({ id: "prj_1" });
    expect(document).toEqual({
      id: "prj_1",
      schemaVersion: 1,
      revision: 0,
      settings: {
        width: 1920,
        height: 1080,
        fps: { numerator: 30, denominator: 1 },
        background: "#000000",
      },
    });
    expect(
      projectDocumentSchema.parse({
        ...document,
        tracks: [{ id: "trk_1", kind: "video", clips: [] }],
        scenes: [{ id: "scn_1" }],
        subtitleTracks: [],
      }),
    ).toEqual(document);
  });

  it("rejects a frame rate outside the MVP set", () => {
    expect(() =>
      projectDocumentSchema.parse({
        ...createProjectDocument({ id: "prj_1" }),
        settings: {
          width: 100,
          height: 100,
          fps: { numerator: 23, denominator: 1 },
          background: "#000",
        },
      }),
    ).toThrow(/frame rate/i);
  });

  it("rejects a document whose schema version is not 1", () => {
    const document = createProjectDocument({ id: "prj_1" });
    expect(() => projectDocumentSchema.parse({ ...document, schemaVersion: 2 })).toThrow();
  });
});
