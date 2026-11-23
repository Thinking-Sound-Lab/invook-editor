// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  FrameRate,
  JsonValue,
  SceneFile,
  SequenceEnd,
  ShapeKind,
  SubtitleTrack,
  TextAlign,
  VisualTransition,
} from "./document.js";

/** Placement derived from the document transform plus an intrinsic size. Not a document field. */
export type LayerBox = {
  x: number;
  y: number;
  width: number;
  height: number;
  scale: number;
  rotation: number;
};

type LayerBase = {
  id: string;
  trackId: string;
  stacking: number;
  start: number;
  duration: number;
  speed: number;
  sourceIn: number;
  opacity: number;
  box: LayerBox;
  enter: VisualTransition;
  exit: VisualTransition;
};

export type ImageLayer = LayerBase & {
  kind: "image";
  assetId: string;
  url: string;
  hasAlpha: boolean;
};

export type TextLayer = LayerBase & {
  kind: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  fill: string;
  align: TextAlign;
};

export type ShapeLayer = LayerBase & {
  kind: "shape";
  shape: ShapeKind;
  fill: string;
};

export type SceneLayer = LayerBase & {
  kind: "scene";
  sceneId: string;
  params: Record<string, JsonValue>;
};

export type VideoLayer = LayerBase & {
  kind: "video";
  assetId: string;
  url: string;
  hasAlpha: boolean;
  assetFps: FrameRate;
};

export type SequenceLayer = LayerBase & {
  kind: "sequence";
  assetId: string;
  url: string;
  hasAlpha: boolean;
  frameCount: number;
  assetFps: FrameRate;
  atEnd: SequenceEnd;
};

export type VisualLayer =
  ImageLayer | TextLayer | ShapeLayer | SceneLayer | VideoLayer | SequenceLayer;

export type AudioSource = {
  id: string;
  trackId: string;
  assetId: string;
  url: string;
  start: number;
  duration: number;
  sourceIn: number;
  speed: number;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  muted: boolean;
};

export type RenderGraph = {
  projectId: string;
  revision: number;
  schemaVersion: number;
  width: number;
  height: number;
  fps: FrameRate;
  background: string;
  duration: number;
  layers: VisualLayer[];
  audio: AudioSource[];
  subtitles: SubtitleTrack[];
  scenes: { id: string; files: SceneFile[] }[];
};

export const GRAPHICS_KINDS = ["image", "text", "shape", "scene"] as const;

export function isGraphicsLayer(
  layer: VisualLayer,
): layer is ImageLayer | TextLayer | ShapeLayer | SceneLayer {
  return (
    layer.kind === "image" ||
    layer.kind === "text" ||
    layer.kind === "shape" ||
    layer.kind === "scene"
  );
}
