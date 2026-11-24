// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  SCHEMA_VERSION,
  type AssetResolver,
  type AudioClip,
  type Clip,
  type ImageClip,
  type ProjectDocument,
  type SceneClip,
  type SequenceClip,
  type ShapeClip,
  type TextClip,
  type Track,
  type VideoClip,
} from "./document.js";
import { TimelineError } from "./errors.js";
import type { AudioSource, LayerBox, RenderGraph, VisualLayer } from "./graph.js";
import { assertAcceptedFrameRate } from "./time.js";
import { placeBox } from "./transform.js";

const TEXT_LINE_HEIGHT = 1.2;

export function resolve(document: ProjectDocument, assetResolver: AssetResolver): RenderGraph {
  const problems: string[] = [];
  if (document.schemaVersion !== SCHEMA_VERSION) {
    problems.push(`schemaVersion must be ${SCHEMA_VERSION}.`);
  }
  if (!document.id) problems.push("Project id is required.");
  if (!Number.isInteger(document.revision) || document.revision < 0) {
    problems.push("revision must be a whole number >= 0.");
  }
  const { settings } = document;
  if (!(settings.width > 0) || !(settings.height > 0)) {
    problems.push("width and height must be positive.");
  }
  if (!settings.background) problems.push("background is required.");
  try {
    assertAcceptedFrameRate(settings.fps);
  } catch (error) {
    problems.push(error instanceof Error ? error.message : String(error));
  }

  const sceneIds = new Set<string>();
  for (const scene of document.scenes) {
    if (sceneIds.has(scene.id)) problems.push(`Duplicate scene id ${scene.id}.`);
    sceneIds.add(scene.id);
    if (!Number.isInteger(scene.duration) || scene.duration <= 0) {
      problems.push(`Scene ${scene.id} duration must be a positive whole number of frames.`);
    }
  }

  const clipIds = new Set<string>();
  const layers: VisualLayer[] = [];
  const audio: AudioSource[] = [];
  let duration = 0;

  document.tracks.forEach((track, index) => {
    if (!track.id) problems.push("Track id is required.");
    const overlap = overlappingClips(track);
    for (const pair of overlap) problems.push(pair);
    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) problems.push(`Duplicate clip id ${clip.id}.`);
      clipIds.add(clip.id);
      const timing = clipTiming(clip, problems);
      if (!timing) continue;
      duration = Math.max(duration, timing.start + timing.duration);
      if (track.hidden && clip.type !== "audio") continue;
      if (clip.type === "audio") {
        const source = audioSource(clip, track, assetResolver, problems);
        if (source) audio.push(source);
        continue;
      }
      if (track.kind === "audio") {
        problems.push(`Clip ${clip.id} is visual and cannot sit on audio track ${track.id}.`);
        continue;
      }
      const layer = visualLayer(clip, track.id, index, settings, assetResolver, sceneIds, problems);
      if (layer) {
        layers.push(layer);
        if (layer.kind === "video" && clip.type === "video") {
          const asset = assetResolver(clip.assetId);
          if (asset?.hasAudio) {
            audio.push({
              id: clip.id,
              trackId: track.id,
              assetId: clip.assetId,
              url: asset.audioUrl ?? asset.url,
              start: clip.start,
              duration: clip.duration,
              sourceIn: clip.sourceIn,
              speed: clip.speed,
              volume: clip.volume,
              fadeIn: clip.fadeIn,
              fadeOut: clip.fadeOut,
              muted: track.muted === true,
            });
          }
        }
      }
    }
  });

  if (problems.length > 0) {
    throw new TimelineError("E_DOCUMENT", problems[0] ?? "Invalid project.", problems);
  }

  return {
    projectId: document.id,
    revision: document.revision,
    schemaVersion: document.schemaVersion,
    width: settings.width,
    height: settings.height,
    fps: settings.fps,
    background: settings.background,
    duration,
    layers,
    audio,
    subtitles: document.subtitleTracks,
    scenes: document.scenes.map((scene) => ({
      id: scene.id,
      files: scene.files.map((file) => ({ path: file.path, hash: file.hash })),
    })),
  };
}

function clipTiming(
  clip: Clip,
  problems: string[],
): { start: number; duration: number } | undefined {
  if (!clip.id) {
    problems.push("Clip id is required.");
    return undefined;
  }
  if (!Number.isInteger(clip.start) || clip.start < 0) {
    problems.push(`Clip ${clip.id} start must be a whole frame >= 0.`);
  }
  if (!Number.isInteger(clip.duration) || clip.duration <= 0) {
    problems.push(`Clip ${clip.id} duration must be a positive whole number of frames.`);
  }
  if (clip.opacity < 0 || clip.opacity > 1) {
    problems.push(`Clip ${clip.id} opacity must be between 0 and 1.`);
  }
  if (!(clip.transform.scale > 0) || !Number.isFinite(clip.transform.scale)) {
    problems.push(`Clip ${clip.id} scale must be positive.`);
  }
  for (const fade of [clip.enter, clip.exit]) {
    if (fade.kind === "none") continue;
    if (!Number.isInteger(fade.duration) || fade.duration < 0) {
      problems.push(`Clip ${clip.id} fades must be whole frames.`);
    }
  }
  return { start: clip.start, duration: clip.duration };
}

function overlappingClips(track: Track): string[] {
  const ordered = [...track.clips].sort(
    (left, right) => left.start - right.start || left.id.localeCompare(right.id),
  );
  const messages: string[] = [];
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (!previous || !current) continue;
    if (current.start < previous.start + previous.duration) {
      messages.push(
        `Clips ${previous.id} and ${current.id} overlap on track ${track.id}. Overlapping content goes on another track.`,
      );
    }
  }
  return messages;
}

function layerBase(
  clip: Clip,
  trackId: string,
  stacking: number,
  box: LayerBox,
  speed: number,
  sourceIn: number,
) {
  return {
    id: clip.id,
    trackId,
    stacking,
    start: clip.start,
    duration: clip.duration,
    speed,
    sourceIn,
    opacity: clip.opacity,
    box,
    enter: clip.enter,
    exit: clip.exit,
  };
}

function visualLayer(
  clip: Exclude<Clip, AudioClip>,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
  assetResolver: AssetResolver,
  sceneIds: Set<string>,
  problems: string[],
): VisualLayer | undefined {
  if (clip.type === "image")
    return imageLayer(clip, trackId, stacking, settings, assetResolver, problems);
  if (clip.type === "text") return textLayer(clip, trackId, stacking, settings);
  if (clip.type === "shape") return shapeLayer(clip, trackId, stacking);
  if (clip.type === "scene")
    return sceneLayer(clip, trackId, stacking, settings, sceneIds, problems);
  if (clip.type === "video")
    return videoLayer(clip, trackId, stacking, settings, assetResolver, problems);
  return sequenceLayer(clip, trackId, stacking, settings, assetResolver, problems);
}

function imageLayer(
  clip: ImageClip,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
  assetResolver: AssetResolver,
  problems: string[],
): VisualLayer | undefined {
  const asset = requireAsset(clip.assetId, "image", clip.id, assetResolver, problems);
  if (!asset) return undefined;
  const speed = positiveSpeed(clip.speed, clip.id, problems);
  return {
    kind: "image",
    ...layerBase(
      clip,
      trackId,
      stacking,
      placeBox(clip.transform, asset.width ?? settings.width, asset.height ?? settings.height),
      speed,
      wholeFrame(clip.sourceIn, clip.id, "sourceIn", problems),
    ),
    assetId: clip.assetId,
    url: asset.url,
    hasAlpha: asset.hasAlpha ?? false,
  };
}

function textLayer(
  clip: TextClip,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
): VisualLayer {
  return {
    kind: "text",
    ...layerBase(
      clip,
      trackId,
      stacking,
      placeBox(clip.transform, settings.width, clip.fontSize * TEXT_LINE_HEIGHT),
      1,
      0,
    ),
    text: clip.text,
    fontFamily: clip.fontFamily,
    fontSize: clip.fontSize,
    fill: clip.fill,
    align: clip.align,
  };
}

function shapeLayer(clip: ShapeClip, trackId: string, stacking: number): VisualLayer {
  return {
    kind: "shape",
    ...layerBase(clip, trackId, stacking, placeBox(clip.transform, clip.width, clip.height), 1, 0),
    shape: clip.shape,
    fill: clip.fill,
  };
}

function sceneLayer(
  clip: SceneClip,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
  sceneIds: Set<string>,
  problems: string[],
): VisualLayer | undefined {
  if (!sceneIds.has(clip.sceneId)) {
    problems.push(`Clip ${clip.id} references missing scene ${clip.sceneId}.`);
    return undefined;
  }
  return {
    kind: "scene",
    ...layerBase(
      clip,
      trackId,
      stacking,
      placeBox(clip.transform, settings.width, settings.height),
      1,
      0,
    ),
    sceneId: clip.sceneId,
    params: clip.params,
  };
}

function videoLayer(
  clip: VideoClip,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
  assetResolver: AssetResolver,
  problems: string[],
): VisualLayer | undefined {
  const asset = requireAsset(clip.assetId, "video", clip.id, assetResolver, problems);
  if (!asset) return undefined;
  const speed = positiveSpeed(clip.speed, clip.id, problems);
  return {
    kind: "video",
    ...layerBase(
      clip,
      trackId,
      stacking,
      placeBox(clip.transform, asset.width ?? settings.width, asset.height ?? settings.height),
      speed,
      wholeFrame(clip.sourceIn, clip.id, "sourceIn", problems),
    ),
    assetId: clip.assetId,
    url: asset.url,
    hasAlpha: asset.hasAlpha ?? false,
    assetFps: asset.fps ?? settings.fps,
  };
}

function sequenceLayer(
  clip: SequenceClip,
  trackId: string,
  stacking: number,
  settings: ProjectDocument["settings"],
  assetResolver: AssetResolver,
  problems: string[],
): VisualLayer | undefined {
  const asset = requireAsset(clip.assetId, "sequence", clip.id, assetResolver, problems);
  if (!asset) return undefined;
  if (!asset.fps || asset.frameCount === undefined) {
    problems.push(`Sequence asset ${clip.assetId} needs a frame rate and a frame count.`);
    return undefined;
  }
  const speed = positiveSpeed(clip.speed, clip.id, problems);
  return {
    kind: "sequence",
    ...layerBase(
      clip,
      trackId,
      stacking,
      placeBox(clip.transform, asset.width ?? settings.width, asset.height ?? settings.height),
      speed,
      wholeFrame(clip.sourceIn, clip.id, "sourceIn", problems),
    ),
    assetId: clip.assetId,
    url: asset.url,
    hasAlpha: asset.hasAlpha ?? false,
    frameCount: asset.frameCount,
    assetFps: asset.fps,
    atEnd: clip.atEnd,
  };
}

function audioSource(
  clip: AudioClip,
  track: Track,
  assetResolver: AssetResolver,
  problems: string[],
): AudioSource | undefined {
  const asset = requireAsset(clip.assetId, "audio", clip.id, assetResolver, problems);
  if (!asset) return undefined;
  return {
    id: clip.id,
    trackId: track.id,
    assetId: clip.assetId,
    url: asset.audioUrl ?? asset.url,
    start: clip.start,
    duration: clip.duration,
    sourceIn: wholeFrame(clip.sourceIn, clip.id, "sourceIn", problems),
    speed: positiveSpeed(clip.speed, clip.id, problems),
    volume: clip.volume,
    fadeIn: clip.fadeIn,
    fadeOut: clip.fadeOut,
    muted: track.muted === true,
  };
}

function requireAsset(
  assetId: string,
  kind: "image" | "video" | "audio" | "sequence",
  clipId: string,
  assetResolver: AssetResolver,
  problems: string[],
) {
  const asset = assetResolver(assetId);
  if (!asset) {
    problems.push(`Clip ${clipId} references missing asset ${assetId}.`);
    return undefined;
  }
  if (asset.kind !== kind) {
    problems.push(`Clip ${clipId} expected a ${kind} asset but ${assetId} is ${asset.kind}.`);
    return undefined;
  }
  return asset;
}

function positiveSpeed(speed: number, clipId: string, problems: string[]): number {
  if (!(speed > 0)) problems.push(`Clip ${clipId} speed must be positive.`);
  return speed;
}

function wholeFrame(value: number, clipId: string, field: string, problems: string[]): number {
  if (!Number.isInteger(value) || value < 0) {
    problems.push(`Clip ${clipId} ${field} must be a whole frame >= 0.`);
  }
  return value;
}
