// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { handler, inspectMedia, packageId } from "./index.js";

describe("@invook/function-ingest", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/function-ingest");
  });

  it("requires an event", async () => {
    await expect(handler(undefined, undefined)).rejects.toThrow("ingest event is required");
  });

  it("reads a PNG and rejects a gapped sequence", () => {
    const png = new Uint8Array(26);
    png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
    png.set([73, 72, 68, 82], 12);
    const view = new DataView(png.buffer);
    view.setUint32(16, 8);
    view.setUint32(20, 4);
    png[25] = 6;
    expect(inspectMedia({ filename: "a.png", contentType: "image/png", bytes: png })).toMatchObject(
      {
        kind: "image",
        width: 8,
        height: 4,
        hasAlpha: true,
        error: null,
      },
    );
    const gap = inspectMedia({
      filename: "frames.zip",
      contentType: "application/zip",
      bytes: zip(["frame_0001.png", "frame_0003.png"]),
      sequence: { fps: 30 },
    });
    expect(gap.error).toContain("gap");
    const ok = inspectMedia({
      filename: "frames.zip",
      contentType: "application/zip",
      bytes: zip(["frame_0001.png", "frame_0002.png"]),
      sequence: { fps: 24 },
    });
    expect(ok).toMatchObject({ kind: "sequence", frameCount: 2, error: null });
  });
});

function zip(names: readonly string[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const name of names) {
    const encoded = new TextEncoder().encode(name);
    const header = new Uint8Array(30 + encoded.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint32(18, 0, true);
    view.setUint16(26, encoded.length, true);
    header.set(encoded, 30);
    parts.push(header);
  }
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}
