// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as contractPackageId } from "@invook/contract";
import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/core" as const;
export const dependsOn = [portsPackageId, schemaPackageId, contractPackageId] as const;

export { completeUpload, createUpload, getAsset, listAssets, ownedAsset } from "./assets.js";
export {
  USER_METADATA_KEY,
  addMonths,
  allowedExportSize,
  billingSummary,
  changePlan,
  chargeFootage,
  currentSubscription,
  footageWindow,
  isAgentPrincipal,
  isFirstPartySession,
  openBillingPortal,
  planState,
  readEntitlement,
  requireAgentAccess,
  requireAgents,
  requireUploadRoom,
  startCheckout,
  subscriptionRecord,
  syncSubscription,
} from "./billing.js";
export type { Entitlement, FootageAllowance, PlanState } from "./billing.js";
export { mediaPath, readCutVideo, saveRenderedCut } from "./cut.js";
export { labelSpeech, planFirstDraft, quietSpans, widenRetakes } from "./cut-words.js";
export type {
  DraftCut,
  DraftSpan,
  RetakeCut,
  SpeechToken,
  Transcript,
  TranscriptWord,
} from "./cut-words.js";
export { planStoryCut } from "./story.js";
export type { StoryClip, StoryCut, StoryPlan, StorySource, StoryStart } from "./story.js";
export { callOperation } from "./dispatch.js";
export {
  ACCESS_TOKEN_SECONDS,
  OAuthError,
  OAuthServer,
  clientName,
  disconnect,
  listConnections,
} from "./oauth.js";
export type { AuthorizeResult, OAuthErrorCode, TokenClaims, TokenResponse } from "./oauth.js";
export { isMadeVideo, readEditing, saveEditing } from "./editing.js";
export type { EditingState } from "./editing.js";
export { InvookError } from "./errors.js";
export type { ErrorCode, LintFinding } from "./errors.js";
export type { BillingConfig, BillingProduct, Platform } from "./platform.js";
export {
  confirmPairing,
  createApiKey,
  createProject,
  getProject,
  hashApiKey,
  issueDevKey,
  LOCAL_DEV_EMAIL,
  listProjects,
  mintApiKey,
  pollPairing,
  principalFromApiKey,
  sha256Text,
  startPairing,
  updateProfile,
  whoami,
} from "./services.js";
