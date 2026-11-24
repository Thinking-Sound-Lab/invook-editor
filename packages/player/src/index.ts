// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as audioPlanPackageId } from "@invook/audio-plan";
import { packageId as runtimePackageId } from "@invook/runtime";
import { packageId as timelinePackageId } from "@invook/timeline";

export const packageId = "@invook/player" as const;
export const dependsOn = [runtimePackageId, audioPlanPackageId, timelinePackageId] as const;

export { correctedMediaTime, createPreview, driftSeconds, frameOf } from "./preview.js";
export type { PreviewController, PreviewMeasurement } from "./preview.js";
