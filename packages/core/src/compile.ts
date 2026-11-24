// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { PublicClip, PublicOperation } from "@invook/contract";
import { applyOperations, type DocumentOperation } from "@invook/ops";
import {
  clipSchema,
  defaultEnter,
  defaultExit,
  defaultTransform,
  frameRate,
  secondsToFrames,
  type Clip,
  type FrameRate,
  type ProjectDocument,
  type Track,
} from "@invook/schema";
import { InvookError } from "./errors.js";

export function compileOperations(
  document: ProjectDocument,
  operations: readonly PublicOperation[],
  newId: (prefix: string) => string,
): DocumentOperation[] {
  let current = document;
  let fps = document.settings.fps;
  const compiled: DocumentOperation[] = [];
  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];
    if (!operation) {
      throw new InvookError("E_VALIDATION", "The batch contains an empty operation");
    }
    const documentOperation = compileOne(current, fps, operation, newId);
    const stepped = applyOperations(current, [documentOperation], { bumpRevision: false });
    if (!stepped.ok) {
      throw new InvookError(stepped.code, stepped.message);
    }
    if (documentOperation.type === "setSettings") {
      fps = documentOperation.settings.fps;
    }
    compiled.push(documentOperation);
    current = stepped.document;
  }
  return compiled;
}

function compileOne(
  document: ProjectDocument,
  fps: FrameRate,
  operation: PublicOperation,
  newId: (prefix: string) => string,
): DocumentOperation {
  switch (operation.op) {
    case "addTrack":
      return {
        type: "addTrack",
        track: {
          id: operation.id ?? newId("trk"),
          kind: operation.kind,
          ...(operation.name ? { name: operation.name } : {}),
          muted: false,
          hidden: false,
          locked: false,
          clips: [],
        },
      };
    case "addClip":
      return {
        type: "addClip",
        trackId: operation.trackId,
        clip: buildClip(operation.clip, fps, newId),
      };
    case "updateClip":
      return {
        type: "updateClip",
        clip: patchClip(requireClip(document, operation.clipId), operation, fps),
      };
    case "moveClip": {
      const clip = requireClip(document, operation.clipId);
      return {
        type: "moveClip",
        clipId: operation.clipId,
        toTrackId: operation.toTrackId ?? clip.trackId,
        start:
          operation.start === undefined ? clip.clip.start : snap(operation.start, fps, "start"),
      };
    }
    case "splitClip":
      return {
        type: "splitClip",
        clipId: operation.clipId,
        at: snap(operation.at, fps, "split"),
        newClipId: newId("clp"),
      };
    case "trimClip": {
      const located = requireClip(document, operation.clipId);
      return {
        type: "trimClip",
        clipId: operation.clipId,
        start:
          operation.start === undefined ? located.clip.start : snap(operation.start, fps, "start"),
        duration:
          operation.duration === undefined
            ? located.clip.duration
            : snapDuration(operation.duration, fps),
        sourceIn:
          operation.sourceIn === undefined
            ? sourceIn(located.clip)
            : located.clip.type === "sequence"
              ? operation.sourceIn
              : snap(operation.sourceIn, fps, "source in"),
      };
    }
    case "removeClip":
      return { type: "removeClip", clipId: operation.clipId };
    case "rippleDelete":
      return { type: "rippleDelete", clipId: operation.clipId };
    case "setSettings":
      return {
        type: "setSettings",
        settings: {
          ...document.settings,
          ...(operation.width !== undefined ? { width: operation.width } : {}),
          ...(operation.height !== undefined ? { height: operation.height } : {}),
          ...(operation.background !== undefined ? { background: operation.background } : {}),
          ...(operation.fps !== undefined ? { fps: frameRate(operation.fps) } : {}),
        },
      };
    default: {
      const neverOp: never = operation;
      throw new InvookError("E_VALIDATION", `Unknown operation ${String(neverOp)}`);
    }
  }
}

function buildClip(clip: PublicClip, fps: FrameRate, newId: (prefix: string) => string): Clip {
  const common = {
    id: clip.id ?? newId("clp"),
    ...(clip.name ? { name: clip.name } : {}),
    start: snap(clip.start, fps, "start"),
    duration: snapDuration(clip.duration, fps),
    transform: { ...defaultTransform, ...clip.transform },
    opacity: clip.opacity ?? 1,
    enter:
      clip.enter?.kind === "fade"
        ? { kind: "fade" as const, duration: snap(clip.enter.duration, fps, "fade") }
        : defaultEnter,
    exit:
      clip.exit?.kind === "fade"
        ? { kind: "fade" as const, duration: snap(clip.exit.duration, fps, "fade") }
        : defaultExit,
  };
  if (clip.type === "video" || clip.type === "audio" || clip.type === "image") {
    return clipSchema.parse({
      ...common,
      type: clip.type,
      assetId: clip.assetId,
      sourceIn: snap(clip.sourceIn ?? 0, fps, "source in"),
      speed: clip.speed ?? 1,
      volume: clip.volume ?? (clip.type === "image" ? 0 : 1),
      fadeIn: snap(clip.fadeIn ?? 0, fps, "fade"),
      fadeOut: snap(clip.fadeOut ?? 0, fps, "fade"),
    });
  }
  if (clip.type === "sequence") {
    return clipSchema.parse({
      ...common,
      type: "sequence",
      assetId: clip.assetId,
      sourceIn: clip.sourceIn ?? 0,
      speed: clip.speed ?? 1,
      atEnd: clip.atEnd ?? "hold",
    });
  }
  if (clip.type === "text") {
    return clipSchema.parse({
      ...common,
      type: "text",
      text: clip.text,
      fontFamily: clip.fontFamily ?? "sans-serif",
      fontSize: clip.fontSize ?? 72,
      fill: clip.fill ?? "#ffffff",
      align: clip.align ?? "center",
    });
  }
  if (clip.type === "shape") {
    return clipSchema.parse({
      ...common,
      type: "shape",
      shape: clip.shape,
      fill: clip.fill ?? "#ffffff",
      width: clip.width ?? 200,
      height: clip.height ?? 200,
    });
  }
  return clipSchema.parse({
    ...common,
    type: "scene",
    sceneId: clip.sceneId,
    params: clip.params ?? {},
  });
}

function patchClip(
  located: { readonly clip: Clip },
  operation: Extract<PublicOperation, { op: "updateClip" }>,
  fps: FrameRate,
): Clip {
  const start =
    operation.patch.start === undefined
      ? located.clip.start
      : snap(operation.patch.start, fps, "start");
  const duration =
    operation.patch.duration === undefined
      ? located.clip.duration
      : snapDuration(operation.patch.duration, fps);
  const opacity = operation.patch.opacity ?? located.clip.opacity;
  const next = { ...located.clip, start, duration, opacity };
  if (next.type === "text" && operation.patch.text !== undefined) {
    return { ...next, text: operation.patch.text };
  }
  if (next.type === "scene" && operation.patch.params) {
    return { ...next, params: operation.patch.params };
  }
  return next;
}

function requireClip(
  document: ProjectDocument,
  clipId: string,
): { readonly trackId: string; readonly clip: Clip } {
  for (const track of document.tracks) {
    const clip = track.clips.find((item) => item.id === clipId);
    if (clip) {
      return { trackId: track.id, clip };
    }
  }
  throw new InvookError("E_CONFLICT", `Clip ${clipId} does not exist`);
}

function sourceIn(clip: Clip): number | null {
  if (
    clip.type === "video" ||
    clip.type === "audio" ||
    clip.type === "image" ||
    clip.type === "sequence"
  ) {
    return clip.sourceIn;
  }
  return null;
}

function snap(seconds: number, fps: FrameRate, label: string): number {
  const frames = secondsToFrames(seconds, fps);
  if (frames < 0) {
    throw new InvookError("E_VALIDATION", `A ${label} cannot be before the first frame`);
  }
  return frames;
}

function snapDuration(seconds: number, fps: FrameRate): number {
  const frames = secondsToFrames(seconds, fps);
  if (frames < 1) {
    throw new InvookError("E_VALIDATION", "A duration must be at least one frame");
  }
  return frames;
}

export function emptyTrack(id: string, kind: Track["kind"]): Track {
  return { id, kind, muted: false, hidden: false, locked: false, clips: [] };
}
