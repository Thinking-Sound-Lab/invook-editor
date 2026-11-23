// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFile } from "node:fs/promises";
import { handler, type VideoEvent } from "./index.js";

const projectPath = process.argv[2];
const outputPath = process.argv[3];
if (!projectPath || !outputPath) {
  console.error("Usage: node dist/cli.js <project.json> <output.mp4>");
  process.exit(1);
}

const source = JSON.parse(await readFile(projectPath, "utf8")) as Omit<
  VideoEvent,
  "kind" | "outputPath"
>;
const result = await handler({ ...source, kind: "video", outputPath });
console.log(JSON.stringify(result));
