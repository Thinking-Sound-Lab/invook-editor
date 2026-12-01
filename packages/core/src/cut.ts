// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { createProcessFfmpegRunner, readMediaInfo, type MediaInfo } from "@invook/renderer";
import { frameRate, framesPerSecond, type AssetRecord, type FrameRate } from "@invook/schema";
import { phoneVideoLimitMessage } from "@invook/schema/limits";
import { ownedAsset } from "./assets.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";

const runner = createProcessFfmpegRunner();

/**
 * Store a video rendered elsewhere (such as the editing agent's timeline render)
 * as a cut in the library, next to the upload it was made from.
 */
export async function saveRenderedCut(
  platform: Platform,
  principal: Principal,
  input: {
    readonly sourceAssetId: string;
    readonly bytes: Uint8Array;
    readonly info: MediaInfo;
  },
) {
  const source = await ownedAsset(platform, principal, input.sourceAssetId);
  const stored = await storeCut(platform, principal, source, { ...input.info, bytes: input.bytes });
  return { ...stored, mediaPath: mediaPath(stored.assetId) };
}

export function mediaPath(assetId: string): string {
  return `/v1/assets/${encodeURIComponent(assetId)}/media`;
}

export async function readCutVideo(
  platform: Platform,
  principal: Principal,
  assetId: string,
): Promise<{
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly durationSeconds: number;
  readonly sizeBytes: number;
}> {
  const loaded = await loadVideo(platform, principal, assetId);
  return {
    bytes: loaded.bytes,
    contentType: loaded.asset.contentType,
    durationSeconds: loaded.info.durationSeconds,
    sizeBytes: loaded.bytes.byteLength,
  };
}

async function loadVideo(platform: Platform, principal: Principal, assetId: string) {
  const asset = await ownedAsset(platform, principal, assetId);
  if (asset.kind !== "video") {
    throw new InvookError("E_VALIDATION", "Cut works on a video file.");
  }
  if (!asset.originalKey) {
    throw new InvookError("E_VALIDATION", "Upload the video before cutting it.");
  }
  const listed = await platform.blobs.list(asset.originalKey);
  const declared = listed.find((item) => item.key === asset.originalKey);
  if (declared) {
    const oversized = phoneVideoLimitMessage({ sizeBytes: declared.size });
    if (oversized) {
      throw new InvookError("E_VALIDATION", oversized);
    }
  }
  const stored = await platform.blobs.get(asset.originalKey);
  if (!stored) {
    throw new InvookError("E_VALIDATION", "Upload the video before cutting it.");
  }
  const sized = phoneVideoLimitMessage({ sizeBytes: stored.size });
  if (sized) {
    throw new InvookError("E_VALIDATION", sized);
  }
  const info = await readMediaInfo(runner, stored.body).catch(asValidation);
  const timed = phoneVideoLimitMessage({
    sizeBytes: stored.size,
    durationSeconds: info.durationSeconds,
  });
  if (timed) {
    throw new InvookError("E_VALIDATION", timed);
  }
  return { asset, bytes: stored.body, info };
}

async function storeCut(
  platform: Platform,
  principal: Principal,
  source: AssetRecord,
  cut: MediaInfo & { readonly bytes: Uint8Array },
) {
  if (cut.bytes.byteLength === 0 || !(cut.durationSeconds > 0)) {
    throw new InvookError("E_VALIDATION", "The cut did not produce a video.");
  }
  const assetId = platform.newId("ast");
  const filename = `cut-${assetId}.mp4`;
  const key = `assets/${source.projectId}/${assetId}/original`;
  await platform.blobs.put(key, cut.bytes, "video/mp4");
  const fps = snapFps(cut.fps);
  const now = platform.now();
  await platform.assets.insert({
    id: assetId,
    projectId: source.projectId,
    ownerId: principal.userId,
    kind: "video",
    status: "ready",
    filename,
    contentType: "video/mp4",
    sizeBytes: cut.bytes.byteLength,
    durationFrames: Math.max(1, Math.round(cut.durationSeconds * framesPerSecond(fps))),
    width: cut.width,
    height: cut.height,
    hasAudio: cut.hasAudio,
    hasAlpha: false,
    fps,
    frameCount: null,
    originalKey: key,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: null,
    attribution: "cut",
    error: null,
    createdAt: now,
    updatedAt: now,
  });
  return {
    assetId,
    durationSeconds: roundSeconds(cut.durationSeconds),
    filename,
  };
}

function snapFps(fps: number | null): FrameRate {
  const choices = [24, 25, 30, 60] as const;
  const rate = fps ?? 30;
  const nearest = choices.reduce((best, item) =>
    Math.abs(item - rate) < Math.abs(best - rate) ? item : best,
  );
  return frameRate(nearest);
}

function roundSeconds(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function asValidation(error: unknown): never {
  if (error instanceof InvookError) {
    throw error;
  }
  throw new InvookError(
    "E_VALIDATION",
    error instanceof Error ? error.message : "ffmpeg could not cut that video.",
  );
}
