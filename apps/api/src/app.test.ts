// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { composition, createApp } from "./app.js";

describe("@invook/api", () => {
  it("answers GET /health", async () => {
    const response = await createApp().request("/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  });

  it("wires storage, the database, and sign-in", () => {
    expect(composition.adapters).toEqual([
      "storage-s3",
      "db-postgres",
      "auth-supabase",
      "billing-dodo",
    ]);
  });
});
