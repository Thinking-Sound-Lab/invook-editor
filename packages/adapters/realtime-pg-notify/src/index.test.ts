// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { adapterId, assertSessionMode, dependsOn, packageId } from "./index.js";

describe("@invook/realtime-pg-notify", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/realtime-pg-notify");
  });
  it("declares its dependency direction", () => {
    expect([...dependsOn]).toEqual(["@invook/ports"]);
  });
  it("names the adapter", () => {
    expect(adapterId).toBe("realtime-pg-notify");
  });

  it("refuses the transaction-mode pooler port", () => {
    expect(() => assertSessionMode("postgres://user:pass@db.example:6543/postgres")).toThrow(
      /5432/,
    );
    expect(() => assertSessionMode("postgres://user:pass@127.0.0.1:5432/invook")).not.toThrow();
  });
});
