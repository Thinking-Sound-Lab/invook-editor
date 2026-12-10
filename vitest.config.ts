// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    conditions: ["development", "import", "module", "default"],
  },
  test: {
    environment: "node",
    include: [
      "apps/**/*.test.ts",
      "packages/**/*.test.ts",
      "infra/**/*.test.ts",
      "scripts/**/*.test.mjs",
    ],
    exclude: [
      "**/dist/**",
      "**/fixtures/**",
      "**/node_modules/**",
      "**/.next/**",
      "**/cdk.out/**",
      "**/*.services.test.ts",
    ],
    passWithNoTests: false,
  },
});
