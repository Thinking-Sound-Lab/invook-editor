// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as contractPackageId } from "@invook/contract";
import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/core" as const;
export const dependsOn = [portsPackageId, schemaPackageId, contractPackageId] as const;

export { completeUpload, createUpload, getAsset, listAssets, ownedAsset } from "./assets.js";
export { dropCutSpan, exportCut, mediaPath, readCutVideo, trimCut } from "./cut.js";
export { applyCutPlan, ensureExport, planCut, runCutHarness } from "./cut-harness.js";
export type {
  CutHarnessResult,
  CutStep,
  CutToolResult,
  CutTranscriber,
  Transcript,
  TranscriptWord,
} from "./cut-harness.js";
export { draftSummary, planFirstDraft } from "./cut-words.js";
export { phoneVideoLimitMessage } from "./phone-video.js";
export { extractSpeechWav } from "./speech-wav.js";
export { callOperation } from "./dispatch.js";
export { InvookError } from "./errors.js";
export type { ErrorCode, LintFinding } from "./errors.js";
export type { Platform } from "./platform.js";
export {
  confirmPairing,
  createProject,
  getProject,
  hashApiKey,
  issueDevKey,
  listProjects,
  mintApiKey,
  pollPairing,
  principalFromApiKey,
  sha256Text,
  startPairing,
  updateProfile,
  whoami,
} from "./services.js";
