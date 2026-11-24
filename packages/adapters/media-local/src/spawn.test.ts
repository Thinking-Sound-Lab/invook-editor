// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createSpawnMedia } from "./index.js";

describe("local media process", () => {
  it("round-trips JSON through the injected process", async () => {
    const media = createSpawnMedia({
      command: "invook-media",
      spawn: async (_command, args, stdin) => {
        const request = JSON.parse(new TextDecoder().decode(stdin)) as { url?: string };
        const body =
          args[0] === "fetch"
            ? {
                bytes: Buffer.from("ok").toString("base64"),
                contentType: "text/plain",
                filename: "a.txt",
              }
            : { kind: "image", error: null };
        expect(request.url ?? "ingest").toBeTruthy();
        return { code: 0, stdout: new TextEncoder().encode(JSON.stringify(body)), stderr: "" };
      },
    });
    const fetched = await media.fetchUrl({ url: "https://example.com/a.txt", maxBytes: 10 });
    expect(new TextDecoder().decode(fetched.bytes)).toBe("ok");
  });
});
