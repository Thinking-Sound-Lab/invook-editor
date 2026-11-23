// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { AssetRecord, JsonValue, ProjectDocument } from "@invook/schema";
import type { Principal } from "@invook/ports";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";
import { sceneKey } from "./services.js";
import { principalFromApiKey } from "./services.js";

const PREVIEW_URL_SECONDS = 4 * 60 * 60;
const ACTIVITY_LIMIT = 50;

export type PreviewViewer =
  | { readonly kind: "owner"; readonly principal: Principal }
  | { readonly kind: "share"; readonly projectId: string };

export type PreviewAsset = {
  readonly id: string;
  readonly kind: AssetRecord["kind"];
  readonly url: string;
  readonly audioUrl?: string;
  readonly hasAlpha: boolean;
  readonly hasAudio: boolean;
  readonly width: number | null;
  readonly height: number | null;
  readonly durationFrames: number | null;
  readonly fps: AssetRecord["fps"];
  readonly frameCount: number | null;
};

export type PreviewSnapshot = {
  readonly projectId: string;
  readonly name: string;
  readonly revision: number;
  readonly document: ProjectDocument;
  readonly assets: readonly PreviewAsset[];
  readonly scenes: readonly {
    readonly id: string;
    readonly name: string;
    readonly files: readonly {
      readonly path: string;
      readonly hash: string;
      readonly content: string;
    }[];
  }[];
  readonly activity: readonly {
    readonly revision: number;
    readonly actor: string;
    readonly createdAt: string;
    readonly ops: readonly JsonValue[];
  }[];
  readonly downloadUrl: string | null;
};

export async function openPreview(
  platform: Platform,
  input: {
    readonly projectId: string;
    readonly bearer: string | null;
    readonly shareToken: string | null;
  },
): Promise<PreviewViewer | null> {
  if (input.bearer?.startsWith("inv_")) {
    const principal = await principalFromApiKey(platform, input.bearer);
    if (!principal) {
      return null;
    }
    const project = await platform.projects.get(input.projectId);
    if (!project || project.ownerId !== principal.userId) {
      return null;
    }
    return { kind: "owner", principal };
  }
  const token =
    input.shareToken ?? (input.bearer && !input.bearer.startsWith("inv_") ? input.bearer : null);
  if (!token) {
    return null;
  }
  const share = await platform.shares.getActive(token);
  if (!share || share.projectId !== input.projectId) {
    return null;
  }
  return { kind: "share", projectId: share.projectId };
}

export async function previewSnapshot(
  platform: Platform,
  projectId: string,
): Promise<PreviewSnapshot> {
  const project = await platform.projects.get(projectId);
  if (!project) {
    throw new InvookError("E_NOT_FOUND", `Project ${projectId} does not exist`);
  }
  const [assets, scenes, activity, downloadUrl] = await Promise.all([
    previewAssets(platform, projectId),
    previewScenes(platform, project.document),
    previewActivity(platform, projectId, project.document.revision),
    latestDownload(platform, projectId),
  ]);
  return {
    projectId: project.id,
    name: project.name,
    revision: project.document.revision,
    document: project.document,
    assets,
    scenes,
    activity,
    downloadUrl,
  };
}

export async function revisionPatch(
  platform: Platform,
  projectId: string,
  revision: number,
): Promise<{
  readonly revision: number;
  readonly ops: readonly JsonValue[];
  readonly actor: string;
  readonly createdAt: string;
  readonly assets: readonly PreviewAsset[];
  readonly scenes: PreviewSnapshot["scenes"];
} | null> {
  const row = await platform.projects.getRevision(projectId, revision);
  if (!row) {
    return null;
  }
  const user = await platform.users.get(row.authorId);
  const touchesScene = row.ops.some(
    (op) =>
      typeof op === "object" &&
      op !== null &&
      "type" in op &&
      String(op.type).toLowerCase().includes("scene"),
  );
  const project = touchesScene ? await platform.projects.get(projectId) : null;
  return {
    revision: row.revision,
    ops: row.ops,
    actor: user?.displayName || "Agent",
    createdAt: row.createdAt,
    assets: await previewAssets(platform, projectId),
    scenes: project ? await previewScenes(platform, project.document) : [],
  };
}

async function previewAssets(platform: Platform, projectId: string): Promise<PreviewAsset[]> {
  const assets = await platform.assets.list({ projectId });
  const resolved: PreviewAsset[] = [];
  for (const asset of assets) {
    const key = asset.proxyKey ?? asset.originalKey;
    if (!key) {
      continue;
    }
    const url = await platform.blobs.presignGet({ key, expiresInSeconds: PREVIEW_URL_SECONDS });
    const audioKey = asset.hasAudio ? `assets/${asset.projectId}/${asset.id}/audio.m4a` : null;
    const audioUrl = audioKey
      ? await platform.blobs.presignGet({ key: audioKey, expiresInSeconds: PREVIEW_URL_SECONDS })
      : undefined;
    resolved.push({
      id: asset.id,
      kind: asset.kind,
      url,
      ...(audioUrl ? { audioUrl } : {}),
      hasAlpha: asset.hasAlpha,
      hasAudio: asset.hasAudio,
      width: asset.width,
      height: asset.height,
      durationFrames: asset.durationFrames,
      fps: asset.fps,
      frameCount: asset.frameCount,
    });
  }
  return resolved;
}

async function previewScenes(platform: Platform, document: ProjectDocument) {
  const scenes = [];
  for (const scene of document.scenes) {
    const files = [];
    for (const file of scene.files) {
      const stored = await platform.blobs.get(sceneKey(file.hash));
      files.push({
        path: file.path,
        hash: file.hash,
        content: stored ? new TextDecoder().decode(stored.body) : "",
      });
    }
    scenes.push({ id: scene.id, name: scene.name, files });
  }
  return scenes;
}

async function previewActivity(platform: Platform, projectId: string, head: number) {
  const start = Math.max(1, head - ACTIVITY_LIMIT + 1);
  const items = [];
  for (let revision = start; revision <= head; revision += 1) {
    const row = await platform.projects.getRevision(projectId, revision);
    if (!row) {
      continue;
    }
    const user = await platform.users.get(row.authorId);
    items.push({
      revision: row.revision,
      actor: user?.displayName || "Agent",
      createdAt: row.createdAt,
      ops: row.ops,
    });
  }
  return items;
}

async function latestDownload(platform: Platform, projectId: string): Promise<string | null> {
  const renders = await platform.renders.listByProject(projectId);
  const completed = renders
    .filter((render) => render.status === "completed" && render.outputKey)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  const outputKey = completed[0]?.outputKey;
  if (!outputKey) {
    return null;
  }
  return platform.blobs.presignGet({ key: outputKey, expiresInSeconds: PREVIEW_URL_SECONDS });
}
