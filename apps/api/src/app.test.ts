// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { silentLogger } from "./log.js";

describe("@invook/api", () => {
  it("answers GET /health", async () => {
    const response = await createApp({ logger: silentLogger }).request("/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });
});
