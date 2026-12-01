// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { SCHEMA_VERSION, frameRate, frameRateSchema, type FrameRate } from "./time.js";
import { timelineSchema } from "./timeline.js";

const idSchema = z.string().trim().min(1).max(128);

export const projectSettingsSchema = z.object({
  width: z.number().int().positive().max(7680),
  height: z.number().int().positive().max(4320),
  fps: frameRateSchema,
  background: z.string().min(1).max(80),
});

/**
 * What an agent has edited in a project: which uploads are its sources, under
 * the short ids the tools use (s1, s2, ...), and the timeline over them.
 */
export const projectEditingSchema = z.object({
  sources: z.array(z.object({ id: idSchema, assetId: idSchema })).max(100),
  timeline: timelineSchema.nullable(),
});

export const projectDocumentSchema = z.object({
  id: idSchema,
  schemaVersion: z.literal(SCHEMA_VERSION),
  revision: z.number().int().nonnegative(),
  settings: projectSettingsSchema,
  editing: projectEditingSchema.optional(),
});

export type ProjectSettings = z.infer<typeof projectSettingsSchema>;
export type ProjectDocument = z.infer<typeof projectDocumentSchema>;
export type ProjectEditing = z.infer<typeof projectEditingSchema>;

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
  });
}
