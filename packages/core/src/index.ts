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
export { dropCutSpan, exportCut, mediaPath, readCutVideo, trimCut } from "./cut.js";
export { applyCutPlan, ensureExport, planCut, runCutHarness } from "./cut-harness.js";
export type {
  CutHarnessResult,
  CutPlanner,
  CutStep,
  CutToolResult,
  CutTranscriber,
} from "./cut-harness.js";
export type { Transcript, TranscriptWord } from "./cut-words.js";
export { compileOperations } from "./compile.js";
export { openPreview, previewSnapshot, revisionPatch } from "./preview-read.js";
export type { PreviewAsset, PreviewSnapshot, PreviewViewer } from "./preview-read.js";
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
  revokePreviewLink,
  readScene,
  setSubtitles,
  sha256Text,
  startPairing,
  undo,
  updateProfile,
  whoami,
  writeScene,
} from "./services.js";
