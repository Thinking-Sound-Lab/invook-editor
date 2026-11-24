// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { fetchPublicUrl, handler, packageId, type FetchDeps } from "./index.js";

describe("@invook/function-fetch", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/function-fetch");
  });

  it("requires an event", async () => {
    await expect(handler(undefined, undefined)).rejects.toThrow("fetch event is required");
  });

  it("downloads a public URL and refuses private addresses", async () => {
    const deps = fakeFetch();
    const result = await fetchPublicUrl("https://cdn.example/clip.png", 100, deps);
    expect(result.bytes).toEqual(new Uint8Array([7]));
    await expect(fetchPublicUrl("http://169.254.169.254/latest", 100, deps)).rejects.toThrow(
      /private|https/,
    );
    await expect(fetchPublicUrl("https://127.0.0.1/secret", 100, deps)).rejects.toThrow(/private/);
    await expect(
      fetchPublicUrl("https://cdn.example/jump", 100, redirectTo("https://10.1.1.1/hidden")),
    ).rejects.toThrow(/private/);
  });
});

function fakeFetch(): FetchDeps {
  return {
    async lookup(hostname) {
      return hostname.endsWith(".example") ? ["93.184.216.34"] : ["127.0.0.1"];
    },
    async fetch() {
      return {
        status: 200,
        headers: { get: () => "image/png" },
        async arrayBuffer() {
          return new Uint8Array([7]).buffer;
        },
      };
    },
  };
}

function redirectTo(location: string): FetchDeps {
  return {
    async lookup() {
      return ["93.184.216.34"];
    },
    async fetch(url) {
      if (url.includes("jump")) {
        return {
          status: 302,
          headers: { get: () => location },
          async arrayBuffer() {
            return new ArrayBuffer(0);
          },
        };
      }
      return {
        status: 200,
        headers: { get: () => "text/plain" },
        async arrayBuffer() {
          return new ArrayBuffer(0);
        },
      };
    },
  };
}
