// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/timeline" as const;

export {
  ACCEPTED_FRAME_RATES,
  SCHEMA_VERSION,
  type AssetKind,
  type AssetResolver,
  type AudioClip,
  type Clip,
  type Fade,
  type FrameRate,
  type ImageClip,
  type ImageFit,
  type ProjectDocument,
  type ProjectSettings,
  type ResolvedAsset,
  type SceneClip,
  type SceneFileRef,
  type SceneRecord,
  type SequenceClip,
  type SequenceEnd,
  type ShapeClip,
  type ShapeKind,
  type SubtitleCue,
  type SubtitleTrack,
  type TextAlign,
  type TextClip,
  type TextStyle,
  type Track,
  type TrackKind,
  type Transform,
  type VideoClip,
} from "./document.js";
export { TimelineError } from "./errors.js";
export {
  type AudioSource,
  GRAPHICS_KINDS,
  type ImageLayer,
  type RenderGraph,
  type SceneLayer,
  type SequenceLayer,
  type ShapeLayer,
  type TextLayer,
  type TextStyleResolved,
  type VideoLayer,
  type VisualLayer,
  isGraphicsLayer,
} from "./graph.js";
export { opacityAtFrame } from "./opacity.js";
export { resolve } from "./resolve.js";
export {
  assertAcceptedFrameRate,
  frameToSeconds,
  framesPerSecond,
  isActive,
  localFrame,
  secondsToFrame,
} from "./time.js";
export { defaultTransform, resolveTransform } from "./transform.js";
