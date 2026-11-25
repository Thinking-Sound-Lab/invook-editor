// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { frameRateSchema } from "./time.js";

export const permissions = ["projects:read", "projects:write", "assets:write"] as const;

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

export const MAX_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_MEDIA_SECONDS = 60 * 60;

/** A phone video for the cut chat. Stricter than the storage ceiling above. */
export const PHONE_VIDEO_BYTES = 1024 * 1024 * 1024;
export const PHONE_VIDEO_SECONDS = 15 * 60;
