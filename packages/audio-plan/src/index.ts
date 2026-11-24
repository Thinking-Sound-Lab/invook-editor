// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as timelinePackageId } from "@invook/timeline";

export const packageId = "@invook/audio-plan" as const;
export const dependsOn = [timelinePackageId] as const;

export {
  MIX_CHANNELS,
  MIX_SAMPLE_RATE,
  audibleSources,
  ffmpegAudioGraph,
  gainAt,
  gainEnvelope,
  planAudio,
  planSource,
  projectFrameSeconds,
} from "./plan.js";
export type { AudioPlan, GainPoint, PlannedSource } from "./plan.js";
