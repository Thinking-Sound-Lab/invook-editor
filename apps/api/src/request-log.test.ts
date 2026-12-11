// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { Platform } from "@invook/core";
import { createApp } from "./app.js";
import { jsonLogger, silentLogger } from "./log.js";
import { loggedPath } from "./request-log.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A logger that keeps its lines, parsed, with the level each was written at. */
function captured() {
  const lines: { level: string; line: Record<string, unknown> }[] = [];
  const logger = jsonLogger(
    (line, level) => lines.push({ level, line: JSON.parse(line) as Record<string, unknown> }),
    () => new Date(),
  );
  const find = (event: string) => lines.find((entry) => entry.line.event === event);
  return { logger, lines, find };
}

/** A platform whose every repository call fails, as when the database is down. */
const brokenPlatform = new Proxy(
  {},
  {
    get: () =>
      new Proxy(
        {},
        {
          get: () => () => {
            throw new Error("the database is down");
          },
        },
      ),
  },
) as Platform;

describe("request lines", () => {
  it("leaves pairing codes out of paths", () => {
    expect(loggedPath("/v1/pairing/K7Q2-9XPD")).toBe("/v1/pairing/:code");
    expect(loggedPath("/v1/pairing/K7Q2-9XPD/confirm")).toBe("/v1/pairing/:code/confirm");
    expect(loggedPath("/v1/pairing")).toBe("/v1/pairing");
    expect(loggedPath("/v1/assets/ast_1/media")).toBe("/v1/assets/ast_1/media");
  });

  it("logs each request with a UUID, and without its query string, where signed links keep their tokens", async () => {
    const { logger, lines, find } = captured();
    const app = createApp({ logger });
    const response = await app.request("/v1/projects?token=secret-token&expires=1", {
      headers: { range: "bytes=0-", "x-amzn-trace-id": "Root=1-abc" },
    });
    expect(response.status).toBe(401);
    const request = find("request");
    expect(request?.level).toBe("info");
    expect(request?.line).toMatchObject({
      method: "GET",
      path: "/v1/projects",
      status: 401,
      range: "bytes=0-",
      trace: "Root=1-abc",
    });
    expect(request?.line.requestId).toMatch(UUID);
    expect(typeof request?.line.ms).toBe("number");
    expect(JSON.stringify(lines)).not.toContain("secret-token");
  });

  it("gives every request its own id", async () => {
    const { logger, lines } = captured();
    const app = createApp({ logger });
    await app.request("/v1/projects");
    await app.request("/v1/projects");
    const ids = lines
      .filter((entry) => entry.line.event === "request")
      .map((e) => e.line.requestId);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });

  it("skips health checks that pass", async () => {
    const { logger, find } = captured();
    await createApp({ logger }).request("/health");
    expect(find("request")).toBeUndefined();
  });

  it("logs a failure no route expected under the request's id, without the pairing code", async () => {
    const { logger, lines, find } = captured();
    const app = createApp({ logger, platform: brokenPlatform, billing: null });
    const response = await app.request("/v1/pairing/K7Q2-9XPD");
    expect(response.status).toBe(400);
    const error = find("error");
    expect(error?.level).toBe("error");
    expect(error?.line).toMatchObject({
      method: "GET",
      path: "/v1/pairing/:code",
      error: "the database is down",
    });
    expect(error?.line.requestId).toBe(find("request")?.line.requestId);
    expect(JSON.stringify(lines)).not.toContain("K7Q2-9XPD");
  });

  it("logs only through the logger it is given", async () => {
    const written: string[] = [];
    const write = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string) => {
      written.push(chunk);
      return true;
    }) as typeof process.stdout.write;
    try {
      await createApp({ logger: silentLogger }).request("/v1/projects");
    } finally {
      process.stdout.write = write;
    }
    expect(written.join("")).not.toContain('"event":"request"');
  });
});
