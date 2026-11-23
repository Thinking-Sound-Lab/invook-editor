// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  Fade,
  FrameRate,
  ImageFit,
  SequenceEnd,
  ShapeKind,
  TextAlign,
  Transform,
} from "./document.js";

export type TextStyleResolved = {
  fontFamily: string;
  fontAssetId: string | undefined;
  fontSize: number;
  fontWeight: number;
  color: string;
  align: TextAlign;
  lineHeight: number;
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
  transform: Transform;
  enter?: Fade;
  exit?: Fade;
};

export type ImageLayer = LayerBase & {
  kind: "image";
  url: string;
  fit: ImageFit;
  hasAlpha: boolean;
};

export type TextLayer = LayerBase & {
  kind: "text";
  text: string;
  style: TextStyleResolved;
};

export type ShapeLayer = LayerBase & {
  kind: "shape";
  shape: ShapeKind;
  fill: string;
  stroke: string;
  strokeWidth: number;
  cornerRadius: number;
};

export type SceneLayer = LayerBase & {
  kind: "scene";
  sceneId: string;
  params: Record<string, unknown>;
};

export type VideoLayer = LayerBase & {
  kind: "video";
  url: string;
  hasAlpha: boolean;
};

export type SequenceLayer = LayerBase & {
  kind: "sequence";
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
