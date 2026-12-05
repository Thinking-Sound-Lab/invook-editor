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
  Overlay,
  PlayedSpan,
  RenderPlan,
  ShownWord,
  ShownZoom,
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
