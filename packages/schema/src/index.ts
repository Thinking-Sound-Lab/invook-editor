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
  MAX_SPEED,
  MIN_CLIP_SECONDS,
  MIN_SPEED,
  SPEED_STEPS,
  TimelineEditError,
  appendSource,
  applyTimelineEdits,
  clipLength,
  clipSpeed,
  createTimeline,
  layerTracks,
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
  MAX_CAPTION_WORDS,
  MAX_ITEMS_PER_TRACK,
  MAX_TRACKS,
  captionStyleSchema,
  captionWordSchema,
  captionsItemSchema,
  layerItemSchema,
  layerTrackSchema,
  motionItemSchema,
  motionParamSchema,
  textItemSchema,
  textStyleSchema,
  zoomItemSchema,
} from "./layers.js";
export type { LayerEdit } from "./layers.js";

export {
  CAPTION_POSITIONS,
  CAPTION_PRESETS,
  CAPTION_STYLES,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_ZOOM_SCALE,
  allItems,
  captionPages,
  captionWordsFrom,
  captionsItem,
  pageAt,
  placeCaptionWords,
  placeZooms,
  planZooms,
  renderPlan,
  setCaptions,
  setZooms,
  TEXT_PRESETS,
  TEXT_STYLES,
  momentIn,
  motionValues,
  textDraft,
  textItems,
  zoomAt,
  zoomItems,
} from "./layer-math.js";
export type {
  CaptionPage,
  CaptionPreset,
  CaptionStyle,
  CaptionWord,
  CaptionsItem,
  Framing,
  LayerItem,
  LayerTrack,
  MotionDraft,
  MotionItem,
  MotionParam,
  Overlay,
  PlayedSpan,
  RenderPlan,
  ShownWord,
  ShownPiece,
  ShownZoom,
  TextDraft,
  TextItem,
  TextPreset,
  TextStyle,
  ZoomDraft,
  ZoomItem,
  ZoomMotion,
} from "./layer-math.js";

export {
  PHONE_VIDEO_BYTES,
  PHONE_VIDEO_SECONDS,
  assetRecordSchema,
  permissions,
} from "./records.js";
export type { AssetKind, AssetRecord, AssetStatus, Permission } from "./records.js";

export { MOTION_LIBRARY } from "./motion-library.js";
export type { LibraryMotion } from "./motion-library.js";

export { TEMPLATES, TEMPLATE_NAMES, applyTemplate } from "./templates.js";
export type { Template, TemplateName } from "./templates.js";

export {
  PLANS,
  TRIAL_DAYS,
  TRIAL_FOOTAGE_HOURS,
  billingIntervals,
  footageLabel,
  isBillingInterval,
  isPlanId,
  planById,
  planIds,
} from "./plans.js";
export type { BillingInterval, Plan, PlanExportSize, PlanId } from "./plans.js";
