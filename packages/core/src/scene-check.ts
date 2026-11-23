// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { lintSceneFile as lintEngineFile, type Finding } from "@invook/scene-lint";
import type { LintFinding } from "./errors.js";

const pathPattern = /^(scene\.(html|css|js)|[A-Za-z0-9][A-Za-z0-9._/-]*)$/;

/**
 * Path confinement stays here. `@invook/scene-lint` owns the other checks,
 * including the heavy-scene warnings. Its findings use `file`; the platform
 * contract uses `path`.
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
  if (/\bwebgpu\b/i.test(content)) {
    findings.push({
      severity: "error",
      path,
      message: "Scenes cannot use WebGPU",
    });
  }
  return [...findings, ...lintEngineFile(path, content).map(fromEngine)];
}

export function fromEngine(finding: Finding): LintFinding {
  return {
    severity: finding.severity,
    path: finding.file,
    message: finding.message,
  };
}
