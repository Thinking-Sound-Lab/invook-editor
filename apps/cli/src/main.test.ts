// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { composition, readVersion, run } from "./main.js";

describe("@invook/cli", () => {
  it("prints help and the package version", async () => {
    expect((await run(["--help"])).exitCode).toBe(0);
    expect(await run(["--version"])).toEqual({ exitCode: 0, stdout: `${readVersion()}\n` });
    expect(readVersion()).toBe("0.0.0");
  });

  it("rejects an unknown command and names its dependencies", async () => {
    expect((await run(["render"])).exitCode).toBe(1);
    expect(composition).toEqual({
      contract: "@invook/contract",
      sdk: "@invook/sdk",
    });
  });
});
