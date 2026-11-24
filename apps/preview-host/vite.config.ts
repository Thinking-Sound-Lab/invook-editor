// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { defineConfig } from "vite";
import { compositionPlugin } from "./vite.composition.ts";

export default defineConfig({
  plugins: [compositionPlugin()],
  server: {
    port: 5174,
    strictPort: true,
  },
});
