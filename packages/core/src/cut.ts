// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import {
  createProcessFfmpegRunner,
  dropSpanMedia,
  keepSpansMedia,
  readMediaInfo,
  trimMedia,
  type MediaInfo,
} from "@invook/renderer";
import { frameRate, framesPerSecond, type AssetRecord, type FrameRate } from "@invook/schema";
import { phoneVideoLimitMessage } from "@invook/schema/limits";
import { ownedAsset } from "./assets.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";

const runner = createProcessFfmpegRunner();

export async function trimCut(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string; readonly start: number; readonly end: number },
) {
  const loaded = await loadVideo(platform, principal, input.assetId);
  assertRange(input.start, input.end, loaded.info.durationSeconds);
  const cut = await trimMedia(runner, {
    bytes: loaded.bytes,
    start: input.start,
    end: Math.min(input.end, loaded.info.durationSeconds),
  }).catch(asValidation);
  return storeCut(platform, principal, loaded.asset, cut, "trim");
}

export async function dropCutSpan(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string; readonly start: number; readonly end: number },
) {
  const loaded = await loadVideo(platform, principal, input.assetId);
  assertRange(input.start, input.end, loaded.info.durationSeconds);
  const end = Math.min(input.end, loaded.info.durationSeconds);
  const head = input.start;
  const tail = loaded.info.durationSeconds - end;
  if (head < 0.05 && tail < 0.05) {
    throw new InvookError(
      "E_VALIDATION",
      "That span covers the whole video, so there is nothing to keep.",
    );
  }
  const cut = await dropSpanMedia(runner, { bytes: loaded.bytes, start: input.start, end }).catch(
    asValidation,
  );
  return storeCut(platform, principal, loaded.asset, cut, "join");
}

export async function keepCutSpans(
  platform: Platform,
  principal: Principal,
  input: {
    readonly assetId: string;
    readonly spans: readonly { readonly start: number; readonly end: number }[];
  },
) {
  const loaded = await loadVideo(platform, principal, input.assetId);
  if (input.spans.length === 0) {
    throw new InvookError("E_VALIDATION", "The first draft found no speech to keep.");
  }
  for (const span of input.spans) {
    assertRange(span.start, span.end, loaded.info.durationSeconds);
  }
  const cut = await keepSpansMedia(runner, { bytes: loaded.bytes, spans: input.spans }).catch(
    asValidation,
  );
  return storeCut(platform, principal, loaded.asset, cut, "join");
}

export async function exportCut(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string },
) {
  const loaded = await loadVideo(platform, principal, input.assetId);
  const stored = await storeCut(
    platform,
    principal,
    loaded.asset,
    {
      ...loaded.info,
      bytes: loaded.bytes,
    },
    "cut",
  );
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

function assertRange(start: number, end: number, duration: number): void {
  if (!(start >= 0) || !(end > start)) {
    throw new InvookError("E_VALIDATION", "The end time has to be after the start time.");
  }
  if (start >= duration) {
    throw new InvookError("E_VALIDATION", "That start time is past the end of the video.");
  }
  if (end > duration + 0.05) {
    throw new InvookError("E_VALIDATION", "That end time is past the end of the video.");
  }
}

async function storeCut(
  platform: Platform,
  principal: Principal,
  source: AssetRecord,
  cut: MediaInfo & { readonly bytes: Uint8Array },
  role: "trim" | "join" | "cut",
) {
  if (cut.bytes.byteLength === 0 || !(cut.durationSeconds > 0)) {
    throw new InvookError("E_VALIDATION", "The cut did not produce a video.");
  }
  const assetId = platform.newId("ast");
  const filename = `${role}-${assetId}.mp4`;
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
    attribution: role === "cut" ? "cut" : null,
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
