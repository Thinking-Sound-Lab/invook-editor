// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RenderGraph, SequenceEnd, VisualLayer } from "@invook/timeline";

/** Matches the Milestone 2 stand-in when a timeline has no usable clip boundary. */
export const DEFAULT_CHUNK_FRAMES = 240;
const CHUNK_MIN_FRAMES = 150;
const CHUNK_MAX_FRAMES = 300;
const WEBGL_CHUNK_FRAMES = 120;
const WEBGL_CHUNK_MIN_FRAMES = 60;
const WEBGL_CHUNK_MAX_FRAMES = 150;

export type PlannedSceneFile = {
  sceneId: string;
  path: string;
  hash: string;
};

export type PlannedImage = {
  assetId: string;
  url: string;
};

export type PlannedVideo = {
  assetId: string;
  url: string;
  kind: "video" | "sequence";
  sourceStart: number;
  sourceEnd: number;
  atEnd?: SequenceEnd;
  frameCount?: number;
};

/** Half-open composition range `[frameStart, frameEnd)`. */
export type RenderChunk = {
  index: number;
  frameStart: number;
  frameEnd: number;
  sceneFiles: PlannedSceneFile[];
  fonts: string[];
  images: PlannedImage[];
  videoFrames: PlannedVideo[];
};

export type RenderPlan = {
  duration: number;
  chunks: RenderChunk[];
  hasAudio: boolean;
};

export type PlanOptions = {
  /** Scene ids whose files use WebGL. The document has no field for this. */
  webglSceneIds?: readonly string[];
};

/**
 * Split a render graph into chunks of about 150–300 frames, ending on a clip
 * boundary when one falls in that window. A WebGL scene uses a shorter window.
 * The lists are what a worker has to fetch for that range.
 */
export function planRender(graph: RenderGraph, options: PlanOptions = {}): RenderPlan {
  const webgl = new Set(options.webglSceneIds ?? []);
  const boundaries = clipBoundaries(graph);
  const chunks: RenderChunk[] = [];
  let start = 0;
  while (start < graph.duration) {
    const heavy = overlapsWebGL(graph, start, webgl);
    const end = chooseEnd(
      start,
      graph.duration,
      boundaries,
      heavy ? WEBGL_CHUNK_FRAMES : DEFAULT_CHUNK_FRAMES,
      heavy ? WEBGL_CHUNK_MIN_FRAMES : CHUNK_MIN_FRAMES,
      heavy ? WEBGL_CHUNK_MAX_FRAMES : CHUNK_MAX_FRAMES,
    );
    chunks.push(describeChunk(graph, chunks.length, start, end));
    start = end;
  }
  if (chunks.length === 0) {
    chunks.push(describeChunk(graph, 0, 0, 0));
  }
  return { duration: graph.duration, chunks, hasAudio: graph.audio.length > 0 };
}

/** Whole frames in a half-open chunk. */
export function framesInChunk(chunk: Pick<RenderChunk, "frameStart" | "frameEnd">): number[] {
  const frames: number[] = [];
  for (let frame = chunk.frameStart; frame < chunk.frameEnd; frame += 1) frames.push(frame);
  return frames;
}

function chooseEnd(
  start: number,
  duration: number,
  boundaries: readonly number[],
  target: number,
  min: number,
  max: number,
): number {
  const remaining = duration - start;
  if (remaining <= max) return duration;
  const goal = start + target;
  const candidates = boundaries.filter((frame) => frame >= start + min && frame <= start + max);
  if (candidates.length === 0) return start + target;
  return candidates.reduce((best, frame) =>
    Math.abs(frame - goal) < Math.abs(best - goal) ? frame : best,
  );
}

function clipBoundaries(graph: RenderGraph): number[] {
  const points = new Set<number>([0, graph.duration]);
  for (const layer of graph.layers) {
    points.add(layer.start);
    points.add(layer.start + layer.duration);
  }
  for (const source of graph.audio) {
    points.add(source.start);
    points.add(source.start + source.duration);
  }
  return [...points].sort((left, right) => left - right);
}

function overlapsWebGL(graph: RenderGraph, start: number, webgl: ReadonlySet<string>): boolean {
  return graph.layers.some(
    (layer) =>
      layer.kind === "scene" &&
      webgl.has(layer.sceneId) &&
      layer.start < start + CHUNK_MAX_FRAMES &&
      layer.start + layer.duration > start,
  );
}

function describeChunk(
  graph: RenderGraph,
  index: number,
  frameStart: number,
  frameEnd: number,
): RenderChunk {
  const active = graph.layers.filter((layer) => overlaps(layer, frameStart, frameEnd));
  const sceneIds = new Set(
    active.filter((layer) => layer.kind === "scene").map((layer) => layer.sceneId),
  );
  const sceneFiles: PlannedSceneFile[] = [];
  for (const scene of graph.scenes) {
    if (!sceneIds.has(scene.id)) continue;
    for (const file of scene.files) {
      sceneFiles.push({ sceneId: scene.id, path: file.path, hash: file.hash });
    }
  }
  const fonts = [
    ...new Set(active.flatMap((layer) => (layer.kind === "text" ? [layer.fontFamily] : []))),
  ].sort();
  const images = uniqueAssets(
    active.flatMap((layer) =>
      layer.kind === "image" ? [{ assetId: layer.assetId, url: layer.url }] : [],
    ),
  );
  const videoFrames = active.flatMap((layer) => sourceRange(layer, frameStart, frameEnd));
  return { index, frameStart, frameEnd, sceneFiles, fonts, images, videoFrames };
}

function sourceRange(layer: VisualLayer, frameStart: number, frameEnd: number): PlannedVideo[] {
  if (layer.kind !== "video" && layer.kind !== "sequence") return [];
  const overlapStart = Math.max(layer.start, frameStart);
  const overlapEnd = Math.min(layer.start + layer.duration, frameEnd);
  if (overlapEnd <= overlapStart) return [];
  const sourceStart = layer.sourceIn + (overlapStart - layer.start) * layer.speed;
  const sourceEnd = layer.sourceIn + (overlapEnd - layer.start) * layer.speed;
  return [
    {
      assetId: layer.assetId,
      url: layer.url,
      kind: layer.kind,
      sourceStart,
      sourceEnd,
      ...(layer.kind === "sequence" ? { atEnd: layer.atEnd, frameCount: layer.frameCount } : {}),
    },
  ];
}

function uniqueAssets(assets: PlannedImage[]): PlannedImage[] {
  const seen = new Set<string>();
  return assets.filter((asset) => {
    if (seen.has(asset.assetId)) return false;
    seen.add(asset.assetId);
    return true;
  });
}

function overlaps(layer: { start: number; duration: number }, start: number, end: number): boolean {
  return layer.start < end && layer.start + layer.duration > start;
}
