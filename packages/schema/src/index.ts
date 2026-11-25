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
  createProjectDocument,
  projectDocumentSchema,
  projectSettingsSchema,
  readProjectDocument,
} from "./document.js";
export type { ProjectDocument, ProjectSettings } from "./document.js";

export {
  MAX_MEDIA_BYTES,
  MAX_MEDIA_SECONDS,
  PHONE_VIDEO_BYTES,
  PHONE_VIDEO_SECONDS,
  assetRecordSchema,
  permissionSchema,
  permissions,
} from "./records.js";
export type { AssetKind, AssetRecord, AssetStatus, Permission } from "./records.js";
