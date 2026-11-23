// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as contractPackageId } from "@invook/contract";
import { packageId as opsPackageId } from "@invook/ops";
import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/core" as const;
export const dependsOn = [
  portsPackageId,
  schemaPackageId,
  opsPackageId,
  contractPackageId,
] as const;

export {
  completeUpload,
  createUpload,
  getAsset,
  importAsset,
  listAssets,
  ownedAsset,
} from "./assets.js";
export { compileOperations } from "./compile.js";
export { callOperation } from "./dispatch.js";
export { InvookError } from "./errors.js";
export type { ErrorCode, LintFinding } from "./errors.js";
export { runImport, runIngest, runJob, runRender } from "./jobs.js";
export type { Platform } from "./platform.js";
export { cancelRender, getRender, renderFrames, startRender, validateProject } from "./renders.js";
export { lintSceneFile } from "./scene-check.js";
export {
  confirmPairing,
  createProject,
  editTimeline,
  getProject,
  hashApiKey,
  issueDevKey,
  listProjects,
  listRevisions,
  listSceneLibraries,
  mintApiKey,
  patchScene,
  pollPairing,
  previewLink,
  principalFromApiKey,
  readScene,
  setSubtitles,
  sha256Text,
  startPairing,
  undo,
  whoami,
  writeScene,
} from "./services.js";
