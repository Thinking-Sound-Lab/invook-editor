// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import {
  MAX_MEDIA_BYTES,
  MAX_SEQUENCE_BYTES,
  frameRate,
  type AssetKind,
  type AssetRecord,
} from "@invook/schema";
import { InvookError } from "./errors.js";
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
    readonly sequence?: { readonly fps: 24 | 25 | 30 | 60; readonly startNumber?: number };
  },
) {
  await ownedProject(platform, principal, input.projectId);
  const limit = input.sequence ? MAX_SEQUENCE_BYTES : MAX_MEDIA_BYTES;
  if (input.sizeBytes > limit) {
    throw new InvookError("E_VALIDATION", `The file is larger than the ${limit} byte limit`);
  }
  const assetId = platform.newId("ast");
  const key = `assets/${input.projectId}/${assetId}/original`;
  const now = platform.now();
  const kind = input.sequence ? "sequence" : kindFromContentType(input.contentType);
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
    fps: input.sequence ? frameRate(input.sequence.fps) : null,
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
  const page = new URL(`/upload/${assetId}`, platform.appOrigin);
  page.searchParams.set("put", upload.uploadUrl);
  return {
    assetId,
    uploadUrl: upload.uploadUrl,
    curl,
    uploadPageUrl: page.toString(),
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
  await platform.assets.update(asset.id, { status: "processing", updatedAt: platform.now() });
  await platform.workflows.start({ kind: "ingest", id: asset.id });
  return { assetId: asset.id, status: "processing" };
}

export async function importAsset(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly url: string;
    readonly name?: string;
    readonly attribution?: string;
    readonly sequence?: { readonly fps: 24 | 25 | 30 | 60; readonly startNumber?: number };
  },
) {
  await ownedProject(platform, principal, input.projectId);
  const url = new URL(input.url);
  if (url.protocol !== "https:") {
    throw new InvookError("E_VALIDATION", "Imports must use https");
  }
  const assetId = platform.newId("ast");
  const now = platform.now();
  const filename = input.name ?? decodeURIComponent(url.pathname.split("/").pop() || "download");
  await platform.assets.insert({
    id: assetId,
    projectId: input.projectId,
    ownerId: principal.userId,
    kind: input.sequence ? "sequence" : "video",
    status: "processing",
    filename,
    contentType: "application/octet-stream",
    sizeBytes: 0,
    durationFrames: null,
    width: null,
    height: null,
    hasAudio: false,
    hasAlpha: false,
    fps: input.sequence ? frameRate(input.sequence.fps) : null,
    frameCount: null,
    originalKey: `assets/${input.projectId}/${assetId}/original`,
    proxyKey: null,
    thumbnailKeys: [],
    sourceUrl: input.url,
    attribution: input.attribution ?? null,
    error: null,
    createdAt: now,
    updatedAt: now,
  });
  await platform.workflows.start({ kind: "import-url", id: assetId });
  return { assetId, status: "processing" };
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
