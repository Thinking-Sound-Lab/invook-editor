// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

export type RuntimeBundle = {
  directory: string;
  hash: string;
};

const pageEntry = fileURLToPath(new URL("../../runtime/src/page.ts", import.meta.url));
const previewEntry = fileURLToPath(new URL("../../player/src/preview-page.ts", import.meta.url));
const sceneKitEntry = fileURLToPath(new URL("../../scene-kit/src/index.ts", import.meta.url));
const vendorEntries = {
  "vendor/animejs": fileURLToPath(
    new URL("../../scene-kit/src/libraries/entries/anime.ts", import.meta.url),
  ),
  "vendor/motion": fileURLToPath(
    new URL("../../scene-kit/src/libraries/entries/motion.ts", import.meta.url),
  ),
  "vendor/lottie-web": fileURLToPath(
    new URL("../../scene-kit/src/libraries/entries/lottie.ts", import.meta.url),
  ),
  "vendor/three": fileURLToPath(
    new URL("../../scene-kit/src/libraries/entries/three.ts", import.meta.url),
  ),
  "vendor/d3": fileURLToPath(
    new URL("../../scene-kit/src/libraries/entries/d3.ts", import.meta.url),
  ),
};

export async function bundleRuntime(): Promise<RuntimeBundle> {
  const directory = join(tmpdir(), `invook-runtime-${process.pid}`);
  await build({
    entryPoints: {
      page: pageEntry,
      preview: previewEntry,
      "scene-kit": sceneKitEntry,
      ...vendorEntries,
    },
    bundle: true,
    format: "esm",
    platform: "browser",
    target: "es2022",
    conditions: ["development", "browser", "import"],
    outdir: directory,
    splitting: false,
    legalComments: "none",
    logLevel: "silent",
  });
  const page = await readFile(join(directory, "page.js"));
  return { directory, hash: createHash("sha256").update(page).digest("hex") };
}
