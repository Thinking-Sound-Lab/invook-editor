// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/scene-lint" as const;

export { lintScene, MAX_SCENE_FILE_BYTES } from "./lint.js";
export type { Finding, LintResult, SceneLintFile } from "./lint.js";
