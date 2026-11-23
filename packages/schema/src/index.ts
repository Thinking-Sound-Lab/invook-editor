// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/schema" as const;

export {
  SCHEMA_VERSION,
  frameRate,
  frameRateSchema,
  framesPerSecond,
  framesToSeconds,
  secondsToFrames,
} from "./time.js";
export type { FrameRate } from "./time.js";

export { jsonValueSchema, toJson } from "./json.js";
export type { JsonValue } from "./json.js";

export {
  clipEnd,
  clipSchema,
  createProjectDocument,
  defaultEnter,
  defaultExit,
  defaultSubtitleStyle,
  defaultTransform,
  projectDocumentSchema,
  projectDurationFrames,
  projectSettingsSchema,
  readProjectDocument,
  sceneFileSchema,
  sceneParams,
  sceneSchema,
  subtitleCueSchema,
  subtitleStyleSchema,
  subtitleTrackSchema,
  subtitleWordSchema,
  trackSchema,
  transformSchema,
  visualTransitionSchema,
} from "./document.js";
export type {
  Clip,
  ClipType,
  ProjectDocument,
  ProjectSettings,
  Scene,
  SceneFile,
  SubtitleCue,
  SubtitleStyle,
  SubtitleTrack,
  SubtitleWord,
  Track,
  TrackKind,
  Transform,
  VisualTransition,
} from "./document.js";

export {
  MAX_MEDIA_BYTES,
  MAX_MEDIA_SECONDS,
  MAX_SCENE_FILE_BYTES,
  MAX_SEQUENCE_BYTES,
  MAX_SEQUENCE_FRAMES,
  assetRecordSchema,
  permissionSchema,
  permissions,
  renderRecordSchema,
} from "./records.js";
export type {
  AssetKind,
  AssetRecord,
  AssetStatus,
  Permission,
  RenderRecord,
  RenderStatus,
} from "./records.js";
