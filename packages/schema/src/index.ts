// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/schema" as const;

export { SCHEMA_VERSION, frameRate, frameRateSchema, framesPerSecond } from "./time.js";
export type { FrameRate } from "./time.js";

export type { JsonValue } from "./json.js";

export {
  createProjectDocument,
  projectDocumentSchema,
  projectEditingSchema,
  projectSettingsSchema,
} from "./document.js";
export type { ProjectDocument, ProjectEditing, ProjectSettings } from "./document.js";

export {
  MIN_CLIP_SECONDS,
  TimelineEditError,
  appendSource,
  applyTimelineEdits,
  createTimeline,
  outputToSource,
  placeClips,
  readTimeline,
  timelineDuration,
  timelineEditSchema,
  timelineSchema,
  videoClips,
} from "./timeline.js";
export type {
  PlacedClip,
  Timeline,
  TimelineClip,
  TimelineEdit,
  TimelineSource,
  VideoTrack,
} from "./timeline.js";

export {
  PHONE_VIDEO_BYTES,
  PHONE_VIDEO_SECONDS,
  assetRecordSchema,
  permissions,
} from "./records.js";
export type { AssetKind, AssetRecord, AssetStatus, Permission } from "./records.js";
