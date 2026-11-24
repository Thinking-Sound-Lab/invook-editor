// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, defineConfig, type Plugin } from "vite";

const root = dirname(fileURLToPath(import.meta.url));

async function bundleComposition(): Promise<string> {
  const result = await build({
    configFile: false,
    root,
    logLevel: "silent",
    resolve: { conditions: ["development", "browser", "module", "import", "default"] },
    build: {
      write: false,
      lib: {
        entry: resolve(root, "src/composition.ts"),
        formats: ["iife"],
        name: "InvookComposition",
        fileName: "composition",
      },
      rollupOptions: {
        output: { inlineDynamicImports: true },
      },
      emptyOutDir: false,
    },
  });
  const output = Array.isArray(result) ? result[0] : result;
  const file = output?.output.find(
    (item) => item.type === "chunk" && item.fileName.includes("composition"),
  );
  if (!file || file.type !== "chunk") {
    throw new Error("The composition bundle was empty");
  }
  return file.code.replaceAll("</script", "<\\/script");
}

function compositionPlugin(): Plugin {
  let code = "";
  return {
    name: "invook-composition",
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const path = request.url?.split("?")[0];
        if (path !== "/composition.js") {
          next();
          return;
        }
        if (!code) {
          code = await bundleComposition();
        }
        response.setHeader("content-type", "text/javascript; charset=utf-8");
        response.end(code);
      });
    },
    async generateBundle() {
      if (!code) {
        code = await bundleComposition();
      }
      this.emitFile({ type: "asset", fileName: "composition.js", source: code });
    },
  };
}

export default defineConfig({
  plugins: [compositionPlugin()],
  server: {
    port: 5174,
    strictPort: true,
  },
});
