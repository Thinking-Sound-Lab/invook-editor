// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Structural project document for the engine.
 *
 * `@invook/schema` owns the real schema (Milestone 2). Field names follow
 * section 4 of the platform plan so replacing this module with a re-export
 * from that package is a mechanical swap. Do not add a second document model.
 */

export const SCHEMA_VERSION = 1;

export const ACCEPTED_FRAME_RATES = [
  { numerator: 24, denominator: 1 },
  { numerator: 25, denominator: 1 },
  { numerator: 30, denominator: 1 },
  { numerator: 60, denominator: 1 },
] as const;

export type FrameRate = {
  numerator: number;
  denominator: number;
};

export type ProjectSettings = {
  width: number;
  height: number;
  fps: FrameRate;
  background: string;
};

export type TrackKind = "video" | "audio" | "overlay";

export type Fade = {
  type: "fade";
  duration: number;
};

export type Transform = {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  anchorX: number;
  anchorY: number;
};

export type TextAlign = "left" | "center" | "right";

export type TextStyle = {
  fontFamily?: string;
  fontAssetId?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  align?: TextAlign;
  lineHeight?: number;
};

export type ClipBase = {
  id: string;
  start: number;
  duration: number;
  transform?: Partial<Transform>;
  opacity?: number;
  enter?: Fade;
  exit?: Fade;
};

export type ImageFit = "contain" | "cover" | "fill";

export type ImageClip = ClipBase & {
  type: "image";
  assetId: string;
  fit?: ImageFit;
};

export type TextClip = ClipBase & {
  type: "text";
  text: string;
  style?: TextStyle;
};

export type ShapeKind = "rect" | "ellipse";

export type ShapeClip = ClipBase & {
  type: "shape";
  shape: ShapeKind;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  cornerRadius?: number;
};

export type SceneClip = ClipBase & {
  type: "scene";
  sceneId: string;
  params?: Record<string, unknown>;
};

export type SequenceEnd = "hold" | "loop" | "nothing";

export type VideoClip = ClipBase & {
  type: "video";
  assetId: string;
  sourceIn: number;
  speed?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
};

export type AudioClip = ClipBase & {
  type: "audio";
  assetId: string;
  sourceIn: number;
  speed?: number;
  volume?: number;
  fadeIn?: number;
  fadeOut?: number;
};

export type SequenceClip = ClipBase & {
  type: "sequence";
  assetId: string;
  sourceIn: number;
  speed?: number;
  atEnd?: SequenceEnd;
};

export type Clip =
  ImageClip | TextClip | ShapeClip | SceneClip | VideoClip | AudioClip | SequenceClip;

export type Track = {
  id: string;
  kind: TrackKind;
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
  clips: Clip[];
};

export type SceneFileRef = {
  path: string;
  contentHash: string;
};

export type SceneRecord = {
  id: string;
  files: SceneFileRef[];
  paramsSchema?: Record<string, unknown>;
  duration: number;
};

export type SubtitleCue = {
  start: number;
  end: number;
  text: string;
  words?: { start: number; end: number; text: string }[];
};

export type SubtitleTrack = {
  id: string;
  cues: SubtitleCue[];
  style?: Record<string, unknown>;
  burnIn?: boolean;
  transcriptId?: string;
};

export type ProjectDocument = {
  id: string;
  schemaVersion: number;
  revision: number;
  settings: ProjectSettings;
  tracks: Track[];
  scenes: SceneRecord[];
  subtitleTracks?: SubtitleTrack[];
};

export type AssetKind = "video" | "audio" | "image" | "sequence" | "font";

export type ResolvedAsset = {
  id: string;
  kind: AssetKind;
  url: string;
  hasAlpha?: boolean;
  width?: number;
  height?: number;
  duration?: number;
  fps?: FrameRate;
  frameCount?: number;
};

export type AssetResolver = (assetId: string) => ResolvedAsset | undefined;
