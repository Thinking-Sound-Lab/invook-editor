// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { jsonValueSchema, type JsonValue } from "./json.js";
import { SCHEMA_VERSION, frameRate, frameRateSchema, type FrameRate } from "./time.js";

const idSchema = z.string().trim().min(1).max(128);
const nameSchema = z.string().trim().min(1).max(200);

export const transformSchema = z.object({
  x: z.number().finite(),
  y: z.number().finite(),
  scale: z.number().finite().positive(),
  rotation: z.number().finite(),
});

export const visualTransitionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("fade"), duration: z.number().int().nonnegative() }),
]);

const clipCommon = {
  id: idSchema,
  name: nameSchema.optional(),
  start: z.number().int().nonnegative(),
  duration: z.number().int().positive(),
  transform: transformSchema,
  opacity: z.number().min(0).max(1),
  enter: visualTransitionSchema,
  exit: visualTransitionSchema,
};

const mediaTiming = {
  assetId: idSchema,
  sourceIn: z.number().int().nonnegative(),
  speed: z.number().finite().positive(),
  volume: z.number().min(0).max(1),
  fadeIn: z.number().int().nonnegative(),
  fadeOut: z.number().int().nonnegative(),
};

export const clipSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("video"), ...clipCommon, ...mediaTiming }),
  z.object({ type: z.literal("audio"), ...clipCommon, ...mediaTiming }),
  z.object({ type: z.literal("image"), ...clipCommon, ...mediaTiming }),
  z.object({
    type: z.literal("sequence"),
    ...clipCommon,
    assetId: idSchema,
    sourceIn: z.number().int().nonnegative(),
    speed: z.number().finite().positive(),
    atEnd: z.enum(["hold", "loop", "none"]),
  }),
  z.object({
    type: z.literal("text"),
    ...clipCommon,
    text: z.string().max(4000),
    fontFamily: z.string().min(1).max(200),
    fontSize: z.number().finite().positive(),
    fill: z.string().min(1).max(80),
    align: z.enum(["left", "center", "right"]),
  }),
  z.object({
    type: z.literal("shape"),
    ...clipCommon,
    shape: z.enum(["rect", "ellipse"]),
    fill: z.string().min(1).max(80),
    width: z.number().finite().positive(),
    height: z.number().finite().positive(),
  }),
  z.object({
    type: z.literal("scene"),
    ...clipCommon,
    sceneId: idSchema,
    params: z.record(z.string(), jsonValueSchema),
  }),
]);

export const trackSchema = z.object({
  id: idSchema,
  name: nameSchema.optional(),
  kind: z.enum(["video", "audio", "overlay"]),
  muted: z.boolean(),
  hidden: z.boolean(),
  locked: z.boolean(),
  clips: z.array(clipSchema),
});

export const sceneFileSchema = z.object({
  path: z.string().min(1).max(240),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
});

export const sceneSchema = z.object({
  id: idSchema,
  name: nameSchema,
  files: z.array(sceneFileSchema).min(1),
  paramsSchema: z.record(z.string(), jsonValueSchema).optional(),
  duration: z.number().int().positive(),
});

export const subtitleWordSchema = z.object({
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string().max(400),
  confidence: z.number().min(0).max(1).optional(),
});

export const subtitleCueSchema = z.object({
  id: idSchema,
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  text: z.string().max(4000),
  words: z.array(subtitleWordSchema).optional(),
});

export const subtitleStyleSchema = z.object({
  fontFamily: z.string().min(1).max(200),
  fontSize: z.number().finite().positive(),
  color: z.string().min(1).max(80),
  background: z.string().min(1).max(80),
  position: z.enum(["bottom", "middle", "top"]),
});

export const subtitleTrackSchema = z.object({
  id: idSchema,
  name: nameSchema.optional(),
  cues: z.array(subtitleCueSchema),
  style: subtitleStyleSchema,
  burnIn: z.boolean(),
  transcriptId: idSchema.optional(),
});

export const projectSettingsSchema = z.object({
  width: z.number().int().positive().max(7680),
  height: z.number().int().positive().max(4320),
  fps: frameRateSchema,
  background: z.string().min(1).max(80),
});

export const projectDocumentSchema = z.object({
  id: idSchema,
  schemaVersion: z.literal(SCHEMA_VERSION),
  revision: z.number().int().nonnegative(),
  settings: projectSettingsSchema,
  tracks: z.array(trackSchema),
  scenes: z.array(sceneSchema),
  subtitleTracks: z.array(subtitleTrackSchema),
});

export type Transform = z.infer<typeof transformSchema>;
export type VisualTransition = z.infer<typeof visualTransitionSchema>;
export type Clip = z.infer<typeof clipSchema>;
export type Track = z.infer<typeof trackSchema>;
export type SceneFile = z.infer<typeof sceneFileSchema>;
export type Scene = z.infer<typeof sceneSchema>;
export type SubtitleWord = z.infer<typeof subtitleWordSchema>;
export type SubtitleCue = z.infer<typeof subtitleCueSchema>;
export type SubtitleStyle = z.infer<typeof subtitleStyleSchema>;
export type SubtitleTrack = z.infer<typeof subtitleTrackSchema>;
export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;
export type ClipType = Clip["type"];
export type TrackKind = Track["kind"];

export const defaultTransform: Transform = { x: 0, y: 0, scale: 1, rotation: 0 };
export const defaultEnter: VisualTransition = { kind: "none" };
export const defaultExit: VisualTransition = { kind: "none" };

export const defaultSubtitleStyle: SubtitleStyle = {
  fontFamily: "sans-serif",
  fontSize: 48,
  color: "#ffffff",
  background: "#000000",
  position: "bottom",
};

export function createProjectDocument(input: {
  readonly id: string;
  readonly width?: number;
  readonly height?: number;
  readonly fps?: FrameRate;
  readonly background?: string;
}): ProjectDocument {
  return projectDocumentSchema.parse({
    id: input.id,
    schemaVersion: SCHEMA_VERSION,
    revision: 0,
    settings: {
      width: input.width ?? 1920,
      height: input.height ?? 1080,
      fps: input.fps ?? frameRate(30),
      background: input.background ?? "#000000",
    },
    tracks: [],
    scenes: [],
    subtitleTracks: [],
  });
}

export function clipEnd(clip: Clip): number {
  return clip.start + clip.duration;
}

export function projectDurationFrames(document: ProjectDocument): number {
  return document.tracks.reduce(
    (max, track) => track.clips.reduce((inner, clip) => Math.max(inner, clipEnd(clip)), max),
    0,
  );
}

/** Read a stored document. Unknown versions fail instead of being guessed. */
export function readProjectDocument(value: unknown): ProjectDocument {
  return projectDocumentSchema.parse(value);
}

export function sceneParams(
  value: Record<string, JsonValue> | undefined,
): Record<string, JsonValue> {
  return value ?? {};
}
