// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    fileParallelism: false,
    include: ["apps/api/src/stack.services.test.ts"],
    testTimeout: 180_000,
    hookTimeout: 180_000,
  },
});
