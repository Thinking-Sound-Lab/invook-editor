// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { createProcessFfmpegRunner, readMediaInfo } from "@invook/renderer";
import { type AssetKind, type AssetRecord } from "@invook/schema";
import { phoneVideoLimitMessage } from "@invook/schema/limits";
import { chargeFootage, requireUploadRoom } from "./billing.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";
import { assetView, ownedProject } from "./services.js";

const runner = createProcessFfmpegRunner();

export async function createUpload(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly filename: string;
    readonly sizeBytes: number;
    readonly contentType: string;
  },
) {
  await ownedProject(platform, principal, input.projectId);
  const limit = phoneVideoLimitMessage({ sizeBytes: input.sizeBytes });
  if (limit) {
    throw new InvookError("E_VALIDATION", limit);
  }
  const kind = kindFromContentType(input.contentType);
  if (kind === "video") {
    // Takes count against the plan; check before the file is sent (ADR 0050).
    await requireUploadRoom(platform, principal);
  }
  const assetId = platform.newId("ast");
  const key = `assets/${input.projectId}/${assetId}/original`;
  const now = platform.now();
  const record: AssetRecord = {
    id: assetId,
    projectId: input.projectId,
    ownerId: principal.userId,
    kind,
    status: "uploading",
    filename: input.filename,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: null,
    frameCount: null,
    originalKey: key,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: null,
    attribution: null,
    error: null,
    createdAt: now,
    updatedAt: now,
  };
  await platform.assets.insert(record);
  const upload = await platform.describeUpload({
    assetId,
    key,
    contentType: input.contentType,
    sizeBytes: input.sizeBytes,
  });
  const curl = `curl -X PUT -H "Content-Type: ${input.contentType}" --upload-file ${shellQuote(input.filename)} ${shellQuote(upload.uploadUrl)}`;
  return {
    assetId,
    uploadUrl: upload.uploadUrl,
    curl,
    expiresAt: upload.expiresAt,
  };
}

export async function completeUpload(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string },
) {
  const asset = await ownedAsset(platform, principal, input.assetId);
  if (asset.status !== "uploading") {
    return { assetId: asset.id, status: asset.status };
  }
  if (!asset.originalKey) {
    throw new InvookError("E_VALIDATION", "Upload the file before completing it");
  }
  const key = asset.originalKey;
  const listed = await platform.blobs.list(key);
  const declared = listed.find((item) => item.key === key);
  if (declared) {
    const oversized = phoneVideoLimitMessage({ sizeBytes: declared.size });
    if (oversized) {
      await refuseUpload(platform, asset, oversized);
      throw new InvookError("E_VALIDATION", oversized);
    }
  }
  const stored = await platform.blobs.get(key);
  if (!stored) {
    throw new InvookError("E_VALIDATION", "Upload the file before completing it");
  }
  const sizeLimit = phoneVideoLimitMessage({ sizeBytes: stored.size });
  if (sizeLimit) {
    await refuseUpload(platform, asset, sizeLimit);
    throw new InvookError("E_VALIDATION", sizeLimit);
  }
  if (asset.kind === "video") {
    const info = await readMediaInfo(runner, stored.body).catch(() => null);
    if (!info) {
      throw new InvookError("E_VALIDATION", "ffmpeg could not read that video.");
    }
    const timed = phoneVideoLimitMessage({
      sizeBytes: stored.size,
      durationSeconds: info.durationSeconds,
    });
    if (timed) {
      await refuseUpload(platform, asset, timed);
      throw new InvookError("E_VALIDATION", timed);
    }
    try {
      await chargeFootage(platform, principal, {
        assetId: asset.id,
        seconds: info.durationSeconds,
      });
    } catch (error) {
      if (error instanceof InvookError) {
        await refuseUpload(platform, asset, error.message);
      }
      throw error;
    }
  }
  // The upload URL works for an hour, so a finished take moves to a key no upload
  // URL can write. Otherwise a longer file could replace it after it was measured
  // and counted against the plan (ADR 0050).
  const finalKey = `assets/${asset.projectId}/${asset.id}/take`;
  await platform.blobs.put(finalKey, stored.body, asset.contentType);
  await platform.blobs.delete(key);
  await platform.assets.update(asset.id, {
    status: "ready",
    originalKey: finalKey,
    updatedAt: platform.now(),
  });
  return { assetId: asset.id, status: "ready" };
}

async function refuseUpload(
  platform: Platform,
  asset: AssetRecord,
  message: string,
): Promise<void> {
  if (asset.originalKey) {
    await platform.blobs.delete(asset.originalKey);
  }
  await platform.assets.update(asset.id, {
    status: "failed",
    error: message,
    updatedAt: platform.now(),
  });
}

export async function listAssets(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly kind?: AssetKind },
) {
  await ownedProject(platform, principal, input.projectId);
  const assets = await platform.assets.list({
    projectId: input.projectId,
    ...(input.kind ? { kind: input.kind } : {}),
  });
  return { assets: assets.map(assetView) };
}

export async function getAsset(
  platform: Platform,
  principal: Principal,
  input: { readonly assetId: string },
) {
  return assetView(await ownedAsset(platform, principal, input.assetId));
}

export async function ownedAsset(
  platform: Platform,
  principal: Principal,
  assetId: string,
): Promise<AssetRecord> {
  const asset = await platform.assets.get(assetId);
  if (!asset || asset.ownerId !== principal.userId) {
    throw new InvookError("E_NOT_FOUND", `Asset ${assetId} does not exist`);
  }
  return asset;
}

function kindFromContentType(contentType: string): AssetKind {
  if (contentType.startsWith("image/")) {
    return "image";
  }
  if (contentType.startsWith("audio/")) {
    return "audio";
  }
  if (contentType.startsWith("font/") || contentType.includes("font")) {
    return "font";
  }
  return "video";
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
