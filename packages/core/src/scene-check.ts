// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { MAX_SCENE_FILE_BYTES } from "@invook/schema";
import type { LintFinding } from "./errors.js";

const pathPattern = /^(scene\.(html|css|js)|[A-Za-z0-9][A-Za-z0-9._/-]*)$/;

/**
 * Structural checks from the scene contract. The engine linter in
 * `@invook/scene-lint` is owned by the engine milestone and is not imported
 * while that package is still a scaffold.
 */
export function lintSceneFile(path: string, content: string): LintFinding[] {
  const findings: LintFinding[] = [];
  if (path.includes("..") || path.startsWith("/") || !pathPattern.test(path)) {
    findings.push({
      severity: "error",
      path,
      message: "Scene paths stay inside the scene folder and use scene.html, scene.css or scene.js",
    });
  }
  if (Buffer.byteLength(content) > MAX_SCENE_FILE_BYTES) {
    findings.push({ severity: "error", path, message: "A scene file must be 256 KB or smaller" });
  }
  if (path.endsWith(".html") && /<script[\s>]/i.test(content)) {
    findings.push({
      severity: "error",
      path,
      message: "scene.html cannot contain a script. Put JavaScript in scene.js",
    });
  }
  if (/\bwebgpu\b|fetch\s*\(|XMLHttpRequest|\bWebSocket\b|https?:\/\//i.test(content)) {
    findings.push({ severity: "error", path, message: "Scenes cannot use the network or WebGPU" });
  }
  if (path.endsWith(".js") && /\bMath\.random\s*\(/.test(content)) {
    findings.push({
      severity: "warning",
      path,
      message: "Math.random is not seekable. Use the scene kit's seeded random",
    });
  }
  if (path.endsWith(".css") && /transition\s*:/.test(content)) {
    findings.push({
      severity: "warning",
      path,
      message: "CSS transitions are not the timeline clock. Use @keyframes",
    });
  }
  if (path.endsWith(".js") && /\bdocument\./.test(content)) {
    findings.push({ severity: "warning", path, message: "Query the scene root, not document" });
  }
  return findings;
}
