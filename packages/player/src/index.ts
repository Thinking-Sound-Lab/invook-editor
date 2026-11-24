// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as audioPlanPackageId } from "@invook/audio-plan";
import { packageId as opsPackageId } from "@invook/ops";
import { packageId as runtimePackageId, reconcileByClipId } from "@invook/runtime";
import type { ClipReconcile } from "@invook/runtime";
import { packageId as schemaPackageId } from "@invook/schema";
import { packageId as timelinePackageId } from "@invook/timeline";

export const packageId = "@invook/player" as const;
export const dependsOn = [
  runtimePackageId,
  audioPlanPackageId,
  timelinePackageId,
  opsPackageId,
  schemaPackageId,
] as const;

export { PATCH_BATCH_MS, createPatchBatch } from "./batch.js";
export type { PatchBatch } from "./batch.js";
export { correctedMediaTime, createPreview, driftSeconds, frameOf } from "./preview.js";
export type { PreviewController, PreviewMeasurement } from "./preview.js";
export { isPreviewCommand, isPreviewNotice, previewMessageVersion } from "./protocol.js";
export type { PreviewCommand, PreviewNotice } from "./protocol.js";
export { reconcileByClipId };
export type { ClipReconcile };
export { createLiveSession } from "./session.js";
export type { ActivityItem, LivePatch, LiveSession } from "./session.js";
