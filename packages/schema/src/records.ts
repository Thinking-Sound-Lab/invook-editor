// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { frameRateSchema } from "./time.js";

export const permissions = [
  "projects:read",
  "projects:write",
  "assets:write",
  "renders:write",
] as const;

export const permissionSchema = z.enum(permissions);
export type Permission = z.infer<typeof permissionSchema>;

export const assetKinds = ["video", "audio", "image", "sequence", "font"] as const;
export const assetStatuses = ["uploading", "processing", "ready", "failed"] as const;

export const assetRecordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  ownerId: z.string().min(1),
  kind: z.enum(assetKinds),
  status: z.enum(assetStatuses),
  filename: z.string().min(1),
  contentType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  durationFrames: z.number().int().nonnegative().nullable(),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  hasAudio: z.boolean(),
  hasAlpha: z.boolean(),
  fps: frameRateSchema.nullable(),
  frameCount: z.number().int().positive().nullable(),
  originalKey: z.string().nullable(),
  proxyKey: z.string().nullable(),
  thumbnailKeys: z.array(z.string()),
  sourceUrl: z.string().nullable(),
  attribution: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type AssetKind = z.infer<typeof assetRecordSchema>["kind"];
export type AssetStatus = z.infer<typeof assetRecordSchema>["status"];
export type AssetRecord = z.infer<typeof assetRecordSchema>;

export const renderStatuses = ["pending", "running", "completed", "failed", "cancelled"] as const;

export const renderRecordSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  ownerId: z.string().min(1),
  revision: z.number().int().nonnegative(),
  status: z.enum(renderStatuses),
  preset: z.enum(["draft", "720p", "1080p"]),
  format: z.literal("mp4"),
  progressCompleted: z.number().int().nonnegative(),
  progressTotal: z.number().int().nonnegative(),
  outputKey: z.string().nullable(),
  contentType: z.string().nullable(),
  /**
   * Which renderer produced the bytes. `chromium` is `@invook/renderer`.
   * `schematic-stand-in` is the test double. `docker` runs the renderer image.
   * `lambda` is Milestone 5.
   */
  engine: z.enum(["chromium", "schematic-stand-in", "docker", "lambda"]),
  error: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type RenderStatus = z.infer<typeof renderRecordSchema>["status"];
export type RenderRecord = z.infer<typeof renderRecordSchema>;

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_MEDIA_SECONDS = 60 * 60;
export const MAX_SEQUENCE_FRAMES = 3600;
export const MAX_SEQUENCE_BYTES = 8 * 1024 * 1024 * 1024;
export const MAX_SCENE_FILE_BYTES = 256 * 1024;
