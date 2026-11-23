// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { MAX_SCENE_FILE_BYTES } from "@invook/schema";
import type { LintFinding } from "./errors.js";

const pathPattern = /^(scene\.(html|css|js)|[A-Za-z0-9][A-Za-z0-9._/-]*)$/;

/**
 * The spike's failing blur stack had 40 filtered layers. A single blur is
 * ordinary. Milestone 1 replaces this count after measuring those scenes.
 */
const HEAVY_FILTER_DECLARATIONS = 8;

/**
 * The spike's 800-iteration shader missed the cost band. Loops of 8 and 48
 * did not. Milestone 1 replaces this bound.
 */
const HEAVY_SHADER_ITERATIONS = 200;

/** A sample frame slower than this gets the same warning. Provisional until Milestone 1. */
export const SLOW_SAMPLE_FRAME_MS = 500;

/**
 * Structural checks from the scene contract, plus the CPU-weight warning from
 * plan section 6.3. `@invook/scene-lint` stays the engine milestone's scaffold
 * and is not imported here. Thresholds above are provisional.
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
  const filters = content.match(/blur\s*\(|backdrop-filter\s*:|box-shadow\s*:/gi)?.length ?? 0;
  if (filters >= HEAVY_FILTER_DECLARATIONS) {
    findings.push({
      severity: "warning",
      path,
      message: `Large CSS filter stack (${filters} blur, backdrop-filter or shadow declarations). The CPU render will be slow and cost more. Use fewer filtered layers, a pre-blurred image, or a smaller canvas scaled up.`,
    });
  }
  let heaviestLoop = 0;
  for (const match of content.matchAll(/for\s*\([^;]{0,120};\s*[^;]{0,80}<\s*(\d+)/g)) {
    const bound = Number(match[1]);
    if (bound > heaviestLoop) {
      heaviestLoop = bound;
    }
  }
  if (heaviestLoop >= HEAVY_SHADER_ITERATIONS) {
    findings.push({
      severity: "warning",
      path,
      message: `Heavy shader loop (${heaviestLoop} iterations). The CPU render will be slow and cost more. Use a smaller shader loop or a smaller canvas scaled up.`,
    });
  }
  return findings;
}
