// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Structural project document for the engine.
 *
 * This matches `@invook/schema` (Milestone 2). Replacing the types below
 * with a re-export from that package is the swap. Resolved assets and the
 * scene object key are engine concerns; they are not document fields.
 */

export const SCHEMA_VERSION = 1 as const;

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

export type JsonValue =
  null | string | number | boolean | JsonValue[] | { readonly [key: string]: JsonValue };

export type Transform = {
  x: number;
  y: number;
  scale: number;
  rotation: number;
};

export type VisualTransition = { kind: "none" } | { kind: "fade"; duration: number };

export type TextAlign = "left" | "center" | "right";
export type ShapeKind = "rect" | "ellipse";
export type SequenceEnd = "hold" | "loop" | "none";

type ClipCommon = {
  id: string;
  name?: string;
  start: number;
  duration: number;
  transform: Transform;
  opacity: number;
  enter: VisualTransition;
  exit: VisualTransition;
};

type MediaTiming = {
  assetId: string;
  sourceIn: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
};

export type VideoClip = { type: "video" } & ClipCommon & MediaTiming;
export type AudioClip = { type: "audio" } & ClipCommon & MediaTiming;
export type ImageClip = { type: "image" } & ClipCommon & MediaTiming;

export type SequenceClip = ClipCommon & {
  type: "sequence";
  assetId: string;
  sourceIn: number;
  speed: number;
  atEnd: SequenceEnd;
};

export type TextClip = ClipCommon & {
  type: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  fill: string;
  align: TextAlign;
};

export type ShapeClip = ClipCommon & {
  type: "shape";
  shape: ShapeKind;
  fill: string;
  width: number;
  height: number;
};

export type SceneClip = ClipCommon & {
  type: "scene";
  sceneId: string;
  params: Record<string, JsonValue>;
};

export type Clip =
  VideoClip | AudioClip | ImageClip | SequenceClip | TextClip | ShapeClip | SceneClip;
export type ClipType = Clip["type"];

export type TrackKind = "video" | "audio" | "overlay";

export type Track = {
  id: string;
  name?: string;
  kind: TrackKind;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  clips: Clip[];
};

export type SceneFile = {
  path: string;
  hash: string;
};

export type Scene = {
  id: string;
  name: string;
  files: SceneFile[];
  paramsSchema?: Record<string, JsonValue>;
  duration: number;
};

export type SubtitleWord = {
  start: number;
  end: number;
  text: string;
  confidence?: number;
};

export type SubtitleCue = {
  id: string;
  start: number;
  end: number;
  text: string;
  words?: SubtitleWord[];
};

export type SubtitleStyle = {
  fontFamily: string;
  fontSize: number;
  color: string;
  background: string;
  position: "bottom" | "middle" | "top";
};

export type SubtitleTrack = {
  id: string;
  name?: string;
  cues: SubtitleCue[];
  style: SubtitleStyle;
  burnIn: boolean;
  transcriptId?: string;
};

export type ProjectSettings = {
  width: number;
  height: number;
  fps: FrameRate;
  background: string;
};

export type ProjectDocument = {
  id: string;
  schemaVersion: typeof SCHEMA_VERSION;
  revision: number;
  settings: ProjectSettings;
  tracks: Track[];
  scenes: Scene[];
  subtitleTracks: SubtitleTrack[];
};

/** Immutable scene bytes. Milestone 2 stores the file at this key. */
export function sceneContentKey(hash: string): string {
  return `scenes/${hash}`;
}

export const defaultTransform: Transform = { x: 0, y: 0, scale: 1, rotation: 0 };
export const defaultEnter: VisualTransition = { kind: "none" };
export const defaultExit: VisualTransition = { kind: "none" };

export type AssetKind = "video" | "audio" | "image" | "sequence" | "font";

/** What the asset resolver returns. `hasAlpha` comes from the asset, never the clip. */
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
  /** True when the video or audio file has an audio stream. */
  hasAudio?: boolean;
  /** Soundtrack, when the picture URL is a silent proxy. */
  audioUrl?: string;
};

export type AssetResolver = (assetId: string) => ResolvedAsset | undefined;
