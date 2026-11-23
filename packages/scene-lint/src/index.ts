// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/scene-lint" as const;

export {
  HEAVY_BLUR_LAYERS,
  HEAVY_SHADER_ITERATIONS,
  lintScene,
  lintSceneFile,
  MAX_SCENE_FILE_BYTES,
  sceneUsesWebGL,
} from "./lint.js";
export type { Finding, LintResult, SceneLintFile } from "./lint.js";
