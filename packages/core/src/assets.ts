// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { MAX_MEDIA_BYTES, type AssetKind, type AssetRecord } from "@invook/schema";
import { InvookError } from "./errors.js";
import { phoneVideoLimitMessage } from "./phone-video.js";
import type { Platform } from "./platform.js";
import { assetView, ownedProject } from "./services.js";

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
  if (input.sizeBytes > MAX_MEDIA_BYTES) {
    throw new InvookError(
      "E_VALIDATION",
      `The file is larger than the ${MAX_MEDIA_BYTES} byte limit`,
    );
  }
  const assetId = platform.newId("ast");
  const key = `assets/${input.projectId}/${assetId}/original`;
  const now = platform.now();
  const kind = kindFromContentType(input.contentType);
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
  const upload = await platform.describeUpload({ assetId, key, contentType: input.contentType });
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
  if (!asset.originalKey || !(await platform.blobs.get(asset.originalKey))) {
    throw new InvookError("E_VALIDATION", "Upload the file before completing it");
  }
  await platform.assets.update(asset.id, { status: "ready", updatedAt: platform.now() });
  return { assetId: asset.id, status: "ready" };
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
