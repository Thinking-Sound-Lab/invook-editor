// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  clipSchema,
  projectDocumentSchema,
  sceneSchema,
  subtitleTrackSchema,
  trackSchema,
  type Clip,
  type ProjectDocument,
  type Scene,
  type SubtitleTrack,
  type Track,
} from "@invook/schema";
import type { ApplyOutcome, DocumentOperation, LocatedClip, OpResult } from "./operations.js";

type Step = { readonly document: ProjectDocument; readonly inverse: readonly DocumentOperation[] };

export function applyOperations(
  document: ProjectDocument,
  operations: readonly DocumentOperation[],
  options?: { readonly bumpRevision?: boolean },
): ApplyOutcome {
  let current = document;
  let inverses: DocumentOperation[] = [];
  const results: OpResult[] = [];
  for (let index = 0; index < operations.length; index += 1) {
    const operation = operations[index];
    if (!operation) {
      return failure(index, "E_VALIDATION", "The batch contains an empty operation");
    }
    const applied = applyOperation(current, operation);
    if (!applied.ok) {
      return { ...applied, index };
    }
    current = applied.document;
    inverses = [...applied.inverse, ...inverses];
    results.push({ index, type: operation.type });
  }
  const revision = options?.bumpRevision === false ? document.revision : document.revision + 1;
  const next = projectDocumentSchema.parse({ ...current, revision });
  return { ok: true, document: next, inverses, results };
}

function applyOperation(
  document: ProjectDocument,
  operation: DocumentOperation,
):
  | { ok: true; document: ProjectDocument; inverse: readonly DocumentOperation[] }
  | { ok: false; code: "E_CONFLICT" | "E_VALIDATION"; message: string } {
  const step = stepOf(document, operation);
  if (!step.ok) {
    return step;
  }
  return { ok: true, document: step.document, inverse: step.inverse };
}

function stepOf(
  document: ProjectDocument,
  operation: DocumentOperation,
): ({ ok: true } & Step) | { ok: false; code: "E_CONFLICT" | "E_VALIDATION"; message: string } {
  switch (operation.type) {
    case "addTrack":
      return addTrack(document, operation.track);
    case "removeTrack":
      return removeTrack(document, operation.trackId);
    case "addClip":
      return addClip(document, operation.trackId, operation.clip);
    case "updateClip":
      return updateClip(document, operation.clip);
    case "moveClip":
      return moveClip(document, operation.clipId, operation.toTrackId, operation.start);
    case "splitClip":
      return splitClip(document, operation.clipId, operation.at, operation.newClipId);
    case "trimClip":
      return trimClip(document, operation);
    case "removeClip":
      return removeClip(document, operation.clipId);
    case "rippleDelete":
      return rippleDelete(document, operation.clipId);
    case "setSettings":
      return {
        ok: true,
        document: { ...document, settings: operation.settings },
        inverse: [{ type: "setSettings", settings: document.settings }],
      };
    case "writeSceneFile":
      return writeSceneFile(document, operation);
    case "removeSceneFile":
      return removeSceneFile(document, operation.sceneId, operation.path);
    case "removeScene":
      return removeScene(document, operation.sceneId);
    case "setSubtitleCues":
      return setSubtitleCues(document, operation.track);
    case "setSubtitleStyle":
      return setSubtitleStyle(document, operation.trackId, operation.style);
    case "removeSubtitleTrack":
      return removeSubtitleTrack(document, operation.trackId);
    default: {
      const neverOp: never = operation;
      return failureBody("E_VALIDATION", `Unknown operation ${String(neverOp)}`);
    }
  }
}

function addTrack(document: ProjectDocument, track: Track): ReturnType<typeof stepOf> {
  const parsed = trackSchema.safeParse(track);
  if (!parsed.success) {
    return failureBody("E_VALIDATION", parsed.error.issues[0]?.message ?? "The track is invalid");
  }
  if (parsed.data.clips.length > 0) {
    return failureBody(
      "E_VALIDATION",
      "A new track starts empty. Add clips in following operations",
    );
  }
  if (document.tracks.some((item) => item.id === parsed.data.id)) {
    return failureBody("E_CONFLICT", `Track ${parsed.data.id} already exists`);
  }
  return {
    ok: true,
    document: { ...document, tracks: [...document.tracks, parsed.data] },
    inverse: [{ type: "removeTrack", trackId: parsed.data.id }],
  };
}

function removeTrack(document: ProjectDocument, trackId: string): ReturnType<typeof stepOf> {
  const track = document.tracks.find((item) => item.id === trackId);
  if (!track) {
    return failureBody("E_CONFLICT", `Track ${trackId} does not exist`);
  }
  if (track.clips.length > 0) {
    return failureBody("E_VALIDATION", `Track ${trackId} still has clips`);
  }
  return {
    ok: true,
    document: { ...document, tracks: document.tracks.filter((item) => item.id !== trackId) },
    inverse: [{ type: "addTrack", track }],
  };
}

function addClip(
  document: ProjectDocument,
  trackId: string,
  clip: Clip,
): ReturnType<typeof stepOf> {
  const track = document.tracks.find((item) => item.id === trackId);
  if (!track) {
    return failureBody("E_CONFLICT", `Track ${trackId} does not exist`);
  }
  const locked = rejectIfLocked(track);
  if (locked) {
    return locked;
  }
  const parsed = clipSchema.safeParse(clip);
  if (!parsed.success) {
    return failureBody("E_VALIDATION", parsed.error.issues[0]?.message ?? "The clip is invalid");
  }
  const kind = rejectKind(track, parsed.data);
  if (kind) {
    return kind;
  }
  const scene = rejectMissingScene(document, parsed.data);
  if (scene) {
    return scene;
  }
  if (findClip(document, parsed.data.id)) {
    return failureBody("E_CONFLICT", `Clip ${parsed.data.id} already exists`);
  }
  const clips = [...track.clips, parsed.data];
  const overlap = rejectOverlap(track.id, clips);
  if (overlap) {
    return overlap;
  }
  return {
    ok: true,
    document: replaceTrack(document, track.id, { ...track, clips }),
    inverse: [{ type: "removeClip", clipId: parsed.data.id }],
  };
}

function updateClip(document: ProjectDocument, clip: Clip): ReturnType<typeof stepOf> {
  const located = findClip(document, clip.id);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${clip.id} does not exist`);
  }
  const locked = rejectIfLocked(located.track);
  if (locked) {
    return locked;
  }
  const parsed = clipSchema.safeParse(clip);
  if (!parsed.success) {
    return failureBody("E_VALIDATION", parsed.error.issues[0]?.message ?? "The clip is invalid");
  }
  const kind = rejectKind(located.track, parsed.data);
  if (kind) {
    return kind;
  }
  const scene = rejectMissingScene(document, parsed.data);
  if (scene) {
    return scene;
  }
  const clips = located.track.clips.map((item) => (item.id === clip.id ? parsed.data : item));
  const overlap = rejectOverlap(located.track.id, clips);
  if (overlap) {
    return overlap;
  }
  return {
    ok: true,
    document: replaceTrack(document, located.track.id, { ...located.track, clips }),
    inverse: [{ type: "updateClip", clip: located.clip }],
  };
}

function moveClip(
  document: ProjectDocument,
  clipId: string,
  toTrackId: string,
  start: number,
): ReturnType<typeof stepOf> {
  if (!Number.isInteger(start) || start < 0) {
    return failureBody("E_VALIDATION", "A clip start must be a whole frame at or after zero");
  }
  const located = findClip(document, clipId);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${clipId} does not exist`);
  }
  const destination = document.tracks.find((item) => item.id === toTrackId);
  if (!destination) {
    return failureBody("E_CONFLICT", `Track ${toTrackId} does not exist`);
  }
  const lockedFrom = rejectIfLocked(located.track);
  if (lockedFrom) {
    return lockedFrom;
  }
  const lockedTo = rejectIfLocked(destination);
  if (lockedTo) {
    return lockedTo;
  }
  const moved = { ...located.clip, start };
  const kind = rejectKind(destination, moved);
  if (kind) {
    return kind;
  }
  if (located.track.id === destination.id) {
    const clips = destination.clips.map((item) => (item.id === clipId ? moved : item));
    const overlap = rejectOverlap(destination.id, clips);
    if (overlap) {
      return overlap;
    }
    return {
      ok: true,
      document: replaceTrack(document, destination.id, { ...destination, clips }),
      inverse: [
        { type: "moveClip", clipId, toTrackId: located.track.id, start: located.clip.start },
      ],
    };
  }
  const sourceClips = located.track.clips.filter((item) => item.id !== clipId);
  const destinationClips = [...destination.clips, moved];
  const overlap = rejectOverlap(destination.id, destinationClips);
  if (overlap) {
    return overlap;
  }
  let next = replaceTrack(document, located.track.id, { ...located.track, clips: sourceClips });
  next = replaceTrack(next, destination.id, { ...destination, clips: destinationClips });
  return {
    ok: true,
    document: next,
    inverse: [{ type: "moveClip", clipId, toTrackId: located.track.id, start: located.clip.start }],
  };
}

function splitClip(
  document: ProjectDocument,
  clipId: string,
  at: number,
  newClipId: string,
): ReturnType<typeof stepOf> {
  const located = findClip(document, clipId);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${clipId} does not exist`);
  }
  const locked = rejectIfLocked(located.track);
  if (locked) {
    return locked;
  }
  if (findClip(document, newClipId)) {
    return failureBody("E_CONFLICT", `Clip ${newClipId} already exists`);
  }
  if (
    !Number.isInteger(at) ||
    at <= located.clip.start ||
    at >= located.clip.start + located.clip.duration
  ) {
    return failureBody("E_VALIDATION", "A split must land on a frame strictly inside the clip");
  }
  const leftDuration = at - located.clip.start;
  const rightDuration = located.clip.duration - leftDuration;
  const left = { ...located.clip, duration: leftDuration };
  const right = shiftSource(
    { ...located.clip, id: newClipId, start: at, duration: rightDuration },
    leftDuration,
  );
  const clips = located.track.clips.flatMap((item) =>
    item.id === clipId ? [left, right] : [item],
  );
  const overlap = rejectOverlap(located.track.id, clips);
  if (overlap) {
    return overlap;
  }
  return {
    ok: true,
    document: replaceTrack(document, located.track.id, { ...located.track, clips }),
    inverse: [
      { type: "removeClip", clipId: newClipId },
      { type: "updateClip", clip: located.clip },
    ],
  };
}

function trimClip(
  document: ProjectDocument,
  operation: Extract<DocumentOperation, { type: "trimClip" }>,
): ReturnType<typeof stepOf> {
  const located = findClip(document, operation.clipId);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${operation.clipId} does not exist`);
  }
  const locked = rejectIfLocked(located.track);
  if (locked) {
    return locked;
  }
  if (
    !Number.isInteger(operation.start) ||
    operation.start < 0 ||
    !Number.isInteger(operation.duration) ||
    operation.duration < 1
  ) {
    return failureBody("E_VALIDATION", "A trim must keep a positive whole-frame duration");
  }
  const trimmed = applyTrim(located.clip, operation.start, operation.duration, operation.sourceIn);
  if (!trimmed.ok) {
    return trimmed;
  }
  const clips = located.track.clips.map((item) =>
    item.id === located.clip.id ? trimmed.clip : item,
  );
  const overlap = rejectOverlap(located.track.id, clips);
  if (overlap) {
    return overlap;
  }
  const previousSource = sourceInOf(located.clip);
  return {
    ok: true,
    document: replaceTrack(document, located.track.id, { ...located.track, clips }),
    inverse: [
      {
        type: "trimClip",
        clipId: located.clip.id,
        start: located.clip.start,
        duration: located.clip.duration,
        sourceIn: previousSource,
      },
    ],
  };
}

function removeClip(document: ProjectDocument, clipId: string): ReturnType<typeof stepOf> {
  const located = findClip(document, clipId);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${clipId} does not exist`);
  }
  const locked = rejectIfLocked(located.track);
  if (locked) {
    return locked;
  }
  const clips = located.track.clips.filter((item) => item.id !== clipId);
  return {
    ok: true,
    document: replaceTrack(document, located.track.id, { ...located.track, clips }),
    inverse: [{ type: "addClip", trackId: located.track.id, clip: located.clip }],
  };
}

function rippleDelete(document: ProjectDocument, clipId: string): ReturnType<typeof stepOf> {
  const located = findClip(document, clipId);
  if (!located) {
    return failureBody("E_CONFLICT", `Clip ${clipId} does not exist`);
  }
  const locked = rejectIfLocked(located.track);
  if (locked) {
    return locked;
  }
  const later = located.track.clips.filter(
    (item) => item.id !== clipId && item.start >= located.clip.start,
  );
  const clips = located.track.clips
    .filter((item) => item.id !== clipId)
    .map((item) =>
      item.start >= located.clip.start
        ? { ...item, start: item.start - located.clip.duration }
        : item,
    );
  const overlap = rejectOverlap(located.track.id, clips);
  if (overlap) {
    return overlap;
  }
  const inverseMoves = [...later]
    .sort((left, right) => right.start - left.start)
    .map(
      (item) =>
        ({
          type: "moveClip",
          clipId: item.id,
          toTrackId: located.track.id,
          start: item.start,
        }) as const,
    );
  return {
    ok: true,
    document: replaceTrack(document, located.track.id, { ...located.track, clips }),
    inverse: [...inverseMoves, { type: "addClip", trackId: located.track.id, clip: located.clip }],
  };
}

function writeSceneFile(
  document: ProjectDocument,
  operation: Extract<DocumentOperation, { type: "writeSceneFile" }>,
): ReturnType<typeof stepOf> {
  const existing = document.scenes.find((scene) => scene.id === operation.sceneId);
  const previousFile = existing?.files.find((file) => file.path === operation.path);
  const files = existing
    ? upsertFile(existing.files, operation.path, operation.hash)
    : [{ path: operation.path, hash: operation.hash }];
  const scene = sceneSchema.parse({
    id: operation.sceneId,
    name: operation.name,
    files,
    duration: operation.duration,
    ...(operation.paramsSchema
      ? { paramsSchema: operation.paramsSchema }
      : existing?.paramsSchema
        ? { paramsSchema: existing.paramsSchema }
        : {}),
  });
  const scenes = existing
    ? document.scenes.map((item) => (item.id === scene.id ? scene : item))
    : [...document.scenes, scene];
  const inverse: DocumentOperation[] = !existing
    ? [{ type: "removeScene", sceneId: scene.id }]
    : previousFile
      ? [
          {
            type: "writeSceneFile",
            sceneId: existing.id,
            name: existing.name,
            path: previousFile.path,
            hash: previousFile.hash,
            duration: existing.duration,
            ...(existing.paramsSchema ? { paramsSchema: existing.paramsSchema } : {}),
          },
        ]
      : [{ type: "removeSceneFile", sceneId: existing.id, path: operation.path }];
  return { ok: true, document: { ...document, scenes }, inverse };
}

function removeSceneFile(
  document: ProjectDocument,
  sceneId: string,
  path: string,
): ReturnType<typeof stepOf> {
  const scene = document.scenes.find((item) => item.id === sceneId);
  if (!scene) {
    return failureBody("E_CONFLICT", `Scene ${sceneId} does not exist`);
  }
  const file = scene.files.find((item) => item.path === path);
  if (!file) {
    return failureBody("E_CONFLICT", `Scene ${sceneId} has no file ${path}`);
  }
  if (
    document.tracks.some((track) =>
      track.clips.some((clip) => clip.type === "scene" && clip.sceneId === sceneId),
    )
  ) {
    if (scene.files.length === 1) {
      return failureBody(
        "E_VALIDATION",
        `Scene ${sceneId} is on the timeline and needs at least one file`,
      );
    }
  }
  const files = scene.files.filter((item) => item.path !== path);
  const scenes =
    files.length === 0
      ? document.scenes.filter((item) => item.id !== sceneId)
      : document.scenes.map((item) => (item.id === sceneId ? { ...scene, files } : item));
  return {
    ok: true,
    document: { ...document, scenes },
    inverse: [
      {
        type: "writeSceneFile",
        sceneId: scene.id,
        name: scene.name,
        path: file.path,
        hash: file.hash,
        duration: scene.duration,
        ...(scene.paramsSchema ? { paramsSchema: scene.paramsSchema } : {}),
      },
    ],
  };
}

function removeScene(document: ProjectDocument, sceneId: string): ReturnType<typeof stepOf> {
  const scene = document.scenes.find((item) => item.id === sceneId);
  if (!scene) {
    return failureBody("E_CONFLICT", `Scene ${sceneId} does not exist`);
  }
  if (
    document.tracks.some((track) =>
      track.clips.some((clip) => clip.type === "scene" && clip.sceneId === sceneId),
    )
  ) {
    return failureBody("E_VALIDATION", `Scene ${sceneId} is still used by a clip`);
  }
  return {
    ok: true,
    document: { ...document, scenes: document.scenes.filter((item) => item.id !== sceneId) },
    inverse: scene.files.map(
      (file) =>
        ({
          type: "writeSceneFile",
          sceneId: scene.id,
          name: scene.name,
          path: file.path,
          hash: file.hash,
          duration: scene.duration,
          ...(scene.paramsSchema ? { paramsSchema: scene.paramsSchema } : {}),
        }) as const,
    ),
  };
}

function setSubtitleCues(
  document: ProjectDocument,
  track: SubtitleTrack,
): ReturnType<typeof stepOf> {
  const parsed = subtitleTrackSchema.safeParse(track);
  if (!parsed.success) {
    return failureBody(
      "E_VALIDATION",
      parsed.error.issues[0]?.message ?? "The subtitle track is invalid",
    );
  }
  for (const cue of parsed.data.cues) {
    if (cue.end <= cue.start) {
      return failureBody("E_VALIDATION", `Cue ${cue.id} must end after it starts`);
    }
  }
  const existing = document.subtitleTracks.find((item) => item.id === parsed.data.id);
  const subtitleTracks = existing
    ? document.subtitleTracks.map((item) => (item.id === parsed.data.id ? parsed.data : item))
    : [...document.subtitleTracks, parsed.data];
  const inverse: DocumentOperation[] = existing
    ? [{ type: "setSubtitleCues", track: existing }]
    : [{ type: "removeSubtitleTrack", trackId: parsed.data.id }];
  return { ok: true, document: { ...document, subtitleTracks }, inverse };
}

function setSubtitleStyle(
  document: ProjectDocument,
  trackId: string,
  style: SubtitleTrack["style"],
): ReturnType<typeof stepOf> {
  const existing = document.subtitleTracks.find((item) => item.id === trackId);
  if (!existing) {
    return failureBody("E_CONFLICT", `Subtitle track ${trackId} does not exist`);
  }
  const track = subtitleTrackSchema.parse({ ...existing, style });
  return {
    ok: true,
    document: {
      ...document,
      subtitleTracks: document.subtitleTracks.map((item) => (item.id === trackId ? track : item)),
    },
    inverse: [{ type: "setSubtitleStyle", trackId, style: existing.style }],
  };
}

function removeSubtitleTrack(
  document: ProjectDocument,
  trackId: string,
): ReturnType<typeof stepOf> {
  const existing = document.subtitleTracks.find((item) => item.id === trackId);
  if (!existing) {
    return failureBody("E_CONFLICT", `Subtitle track ${trackId} does not exist`);
  }
  return {
    ok: true,
    document: {
      ...document,
      subtitleTracks: document.subtitleTracks.filter((item) => item.id !== trackId),
    },
    inverse: [{ type: "setSubtitleCues", track: existing }],
  };
}

function shiftSource(clip: Clip, leftDuration: number): Clip {
  if (clip.type === "video" || clip.type === "audio" || clip.type === "image") {
    return { ...clip, sourceIn: clip.sourceIn + Math.round(leftDuration * clip.speed) };
  }
  if (clip.type === "sequence") {
    return { ...clip, sourceIn: clip.sourceIn + Math.round(leftDuration * clip.speed) };
  }
  return clip;
}

function sourceInOf(clip: Clip): number | null {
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

function applyTrim(
  clip: Clip,
  start: number,
  duration: number,
  sourceIn: number | null,
): { ok: true; clip: Clip } | { ok: false; code: "E_VALIDATION"; message: string } {
  if (
    clip.type === "video" ||
    clip.type === "audio" ||
    clip.type === "image" ||
    clip.type === "sequence"
  ) {
    if (sourceIn === null || !Number.isInteger(sourceIn) || sourceIn < 0) {
      return failureBody(
        "E_VALIDATION",
        "Trimming a media clip includes a whole-frame source in-point",
      );
    }
    return { ok: true, clip: { ...clip, start, duration, sourceIn } };
  }
  return { ok: true, clip: { ...clip, start, duration } };
}

function upsertFile(files: Scene["files"], path: string, hash: string): Scene["files"] {
  const next = files.filter((file) => file.path !== path);
  return [...next, { path, hash }];
}

function findClip(document: ProjectDocument, clipId: string): LocatedClip | null {
  for (let trackIndex = 0; trackIndex < document.tracks.length; trackIndex += 1) {
    const track = document.tracks[trackIndex];
    if (!track) {
      continue;
    }
    const clipIndex = track.clips.findIndex((clip) => clip.id === clipId);
    const clip = track.clips[clipIndex];
    if (clipIndex >= 0 && clip) {
      return { track, clip, trackIndex, clipIndex };
    }
  }
  return null;
}

function replaceTrack(document: ProjectDocument, trackId: string, track: Track): ProjectDocument {
  return {
    ...document,
    tracks: document.tracks.map((item) => (item.id === trackId ? track : item)),
  };
}

function rejectIfLocked(track: Track): { ok: false; code: "E_VALIDATION"; message: string } | null {
  if (track.locked) {
    return failureBody("E_VALIDATION", `Track ${track.id} is locked`);
  }
  return null;
}

function rejectKind(
  track: Track,
  clip: Clip,
): { ok: false; code: "E_VALIDATION"; message: string } | null {
  const visual = clip.type !== "audio";
  if (track.kind === "audio" && visual) {
    return failureBody(
      "E_VALIDATION",
      `Track ${track.id} is an audio track and cannot hold a ${clip.type} clip`,
    );
  }
  if (track.kind !== "audio" && clip.type === "audio") {
    return failureBody("E_VALIDATION", `Audio clips belong on an audio track`);
  }
  return null;
}

function rejectMissingScene(
  document: ProjectDocument,
  clip: Clip,
): { ok: false; code: "E_CONFLICT"; message: string } | null {
  if (clip.type === "scene" && !document.scenes.some((scene) => scene.id === clip.sceneId)) {
    return failureBody("E_CONFLICT", `Scene ${clip.sceneId} does not exist`);
  }
  return null;
}

function rejectOverlap(
  trackId: string,
  clips: readonly Clip[],
): { ok: false; code: "E_VALIDATION"; message: string } | null {
  const ordered = [...clips].sort(
    (left, right) => left.start - right.start || left.id.localeCompare(right.id),
  );
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (previous && current && current.start < previous.start + previous.duration) {
      return failureBody("E_VALIDATION", `Clips overlap on track ${trackId}`);
    }
  }
  return null;
}

function failure(
  index: number,
  code: "E_CONFLICT" | "E_VALIDATION",
  message: string,
): ApplyOutcome {
  return { ok: false, code, message, index };
}

function failureBody<Code extends "E_CONFLICT" | "E_VALIDATION">(
  code: Code,
  message: string,
): { ok: false; code: Code; message: string } {
  return { ok: false, code, message };
}
