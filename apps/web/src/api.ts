// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { InvookClient } from "@invook/sdk";

export function apiOrigin(): string {
  return import.meta.env.VITE_INVOOK_ORIGIN || "http://127.0.0.1:3000";
}

export function authedClient(token: string): InvookClient {
  return new InvookClient({ baseUrl: apiOrigin(), apiKey: token });
}

export type LibraryVideo = {
  readonly assetId: string;
  readonly filename: string;
  readonly durationSeconds: number | null;
  readonly mediaPath: string;
};

export type CutReply = {
  readonly reply: string;
  readonly assetId: string;
  readonly durationSeconds: number;
  readonly filename: string;
  readonly mediaPath: string;
};

export async function listCuts(token: string): Promise<LibraryVideo[]> {
  const client = authedClient(token);
  const listed = (await client.call("list_projects", {})) as {
    projects: { projectId: string }[];
  };
  const videos: LibraryVideo[] = [];
  for (const project of listed.projects) {
    const assets = (await client.call("list_assets", {
      projectId: project.projectId,
      kind: "video",
    })) as {
      assets: {
        assetId: string;
        filename: string;
        status: string;
        durationFrames: number | null;
        fps: number | null;
      }[];
    };
    for (const asset of assets.assets) {
      if (asset.status !== "ready" || !asset.filename.startsWith("cut-")) {
        continue;
      }
      videos.push({
        assetId: asset.assetId,
        filename: asset.filename,
        durationSeconds:
          asset.durationFrames && asset.fps ? asset.durationFrames / asset.fps : null,
        mediaPath: `/v1/assets/${encodeURIComponent(asset.assetId)}/media`,
      });
    }
  }
  return videos;
}

export async function ensureCutsProject(token: string): Promise<string> {
  const client = authedClient(token);
  const stored = localStorage.getItem("invook-cuts-project");
  if (stored) {
    try {
      await client.call("get_project", { projectId: stored, detail: "summary" });
      return stored;
    } catch {
      localStorage.removeItem("invook-cuts-project");
    }
  }
  const listed = (await client.call("list_projects", {})) as {
    projects: { projectId: string; name: string }[];
  };
  const found = listed.projects.find((project) => project.name === "Cuts");
  const projectId =
    found?.projectId ??
    ((await client.call("create_project", { name: "Cuts" })) as { projectId: string }).projectId;
  localStorage.setItem("invook-cuts-project", projectId);
  return projectId;
}

export async function uploadPhoneVideo(
  token: string,
  projectId: string,
  file: File,
): Promise<string> {
  const client = authedClient(token);
  const contentType =
    file.type || (file.name.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4");
  const created = (await client.call("create_upload", {
    projectId,
    filename: file.name,
    sizeBytes: file.size,
    contentType,
  })) as { assetId: string; uploadUrl: string };
  const uploaded = await fetch(created.uploadUrl, {
    method: "PUT",
    headers: { "content-type": contentType },
    body: file,
  });
  if (!uploaded.ok) {
    throw new Error("The upload was refused.");
  }
  await client.call("complete_upload", { assetId: created.assetId });
  return created.assetId;
}

export async function sendCut(token: string, assetId: string, message: string): Promise<CutReply> {
  return (await authedClient(token).request("POST", "/v1/cut/chat", {
    assetId,
    message,
  })) as CutReply;
}

export async function loadMedia(token: string, mediaPath: string): Promise<Blob> {
  const response = await fetch(new URL(mediaPath, apiOrigin()), {
    headers: { authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw new Error("The video could not be loaded.");
  }
  return response.blob();
}
