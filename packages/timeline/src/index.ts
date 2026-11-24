// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/timeline" as const;

export {
  ACCEPTED_FRAME_RATES,
  SCHEMA_VERSION,
  defaultEnter,
  defaultExit,
  defaultTransform,
  sceneContentKey,
  type AssetKind,
  type AssetResolver,
  type AudioClip,
  type Clip,
  type ClipType,
  type FrameRate,
  type ImageClip,
  type JsonValue,
  type ProjectDocument,
  type ProjectSettings,
  type ResolvedAsset,
  type Scene,
  type SceneClip,
  type SceneFile,
  type SequenceClip,
  type SequenceEnd,
  type ShapeClip,
  type ShapeKind,
  type SubtitleCue,
  type SubtitleStyle,
  type SubtitleTrack,
  type SubtitleWord,
  type TextAlign,
  type TextClip,
  type Track,
  type TrackKind,
  type Transform,
  type VideoClip,
  type VisualTransition,
} from "./document.js";
export { TimelineError } from "./errors.js";
export {
  type AudioSource,
  GRAPHICS_KINDS,
  type ImageLayer,
  type LayerBox,
  type RenderGraph,
  type SceneLayer,
  type SequenceLayer,
  type ShapeLayer,
  type TextLayer,
  type VideoLayer,
  type VisualLayer,
  isGraphicsLayer,
} from "./graph.js";
export { opacityAtFrame } from "./opacity.js";
export { resolve } from "./resolve.js";
export { sequenceSourceFrame, sourceFrameIndex, sourceTimeSeconds } from "./sequence.js";
export type { SourceFrameInput } from "./sequence.js";
export {
  assertAcceptedFrameRate,
  frameToSeconds,
  framesPerSecond,
  framesToSeconds,
  isActive,
  localFrame,
  secondsToFrame,
  secondsToFrames,
} from "./time.js";
export { placeBox } from "./transform.js";
