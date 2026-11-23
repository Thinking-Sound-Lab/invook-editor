// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { packageId as playerPackageId } from "@invook/player";
import { packageId as runtimePackageId } from "@invook/runtime";

describe("@invook/preview-host", () => {
  it("depends on the runtime and the player", () => {
    expect([runtimePackageId, playerPackageId]).toEqual(["@invook/runtime", "@invook/player"]);
  });
});
