// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { framesToSeconds, type FrameRate } from "@invook/schema";
import type { DocumentOperation } from "./operations.js";

/** One sentence, without the actor. The page prefixes the person's name. */
export function describeActivity(operations: readonly DocumentOperation[], fps: FrameRate): string {
  if (operations.length === 0) {
    return "updated the project";
  }
  return operations.map((operation) => describeOne(operation, fps)).join("; ");
}

export function formatTimecode(frames: number, fps: FrameRate): string {
  const total = Math.max(0, Math.floor(framesToSeconds(frames, fps)));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function describeOne(operation: DocumentOperation, fps: FrameRate): string {
  switch (operation.type) {
    case "addClip":
      return `${added(operation.clip.type)} at ${formatTimecode(operation.clip.start, fps)}`;
    case "updateClip":
      return `${edited(operation.clip.type)} at ${formatTimecode(operation.clip.start, fps)}`;
    case "moveClip":
      return `moved a clip to ${formatTimecode(operation.start, fps)}`;
    case "trimClip":
      return `trimmed a clip at ${formatTimecode(operation.start, fps)}`;
    case "splitClip":
      return `split a clip at ${formatTimecode(operation.at, fps)}`;
    case "removeClip":
    case "rippleDelete":
      return "removed a clip";
    case "addTrack":
      return "added a track";
    case "removeTrack":
      return "removed a track";
    case "setSettings":
      return "changed the project settings";
    case "writeSceneFile":
      return "edited a scene";
    case "removeSceneFile":
    case "removeScene":
      return "removed a scene";
    case "setSubtitleCues":
      return "updated the captions";
    case "setSubtitleStyle":
      return "restyled the captions";
    case "removeSubtitleTrack":
      return "removed the captions";
    default: {
      const neverOp: never = operation;
      return `updated the project (${String(neverOp)})`;
    }
  }
}

function added(type: string): string {
  if (type === "text") return "added a title";
  if (type === "shape") return "added a shape";
  if (type === "scene") return "added a scene";
  if (type === "audio") return "added audio";
  return "added a clip";
}

function edited(type: string): string {
  if (type === "text") return "edited a title";
  if (type === "shape") return "edited a shape";
  if (type === "scene") return "edited a scene";
  return "edited a clip";
}
