// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { LayerItem, LayerTrack } from "@invook/schema/layer-math";
import { InvookClient } from "@invook/sdk";
import { currentToken, writeSession } from "./session";

export function apiOrigin(): string {
  return process.env.NEXT_PUBLIC_INVOOK_ORIGIN || "http://127.0.0.1:3000";
}

export function authedClient(token: string): InvookClient {
  return new InvookClient({ baseUrl: apiOrigin(), apiKey: currentToken(token) });
}

export type VideoProject = {
  readonly projectId: string;
  readonly name: string;
  /** Videos uploaded into it. */
  readonly takes: number;
  /** Length of the uploads together, when known. */
  readonly recordedSeconds: number | null;
  readonly exports: number;
};

/** The person's projects, newest first, with how many takes and exports each holds. */
export async function listVideoProjects(token: string): Promise<VideoProject[]> {
  const client = authedClient(token);
  const listed = (await client.call("list_projects", { limit: 100 })) as {
    projects: { projectId: string; name: string }[];
  };
  return Promise.all(
    listed.projects.map(async (project) => {
      const assets = (
        (await client.call("list_assets", { projectId: project.projectId, kind: "video" })) as {
          assets: {
            assetId: string;
            filename: string;
            status: string;
            durationFrames: number | null;
            fps: number | null;
          }[];
        }
      ).assets.filter((asset) => asset.status === "ready");
      const made = (asset: { assetId: string; filename: string }) =>
        ["trim", "join", "cut"].some((role) => asset.filename === `${role}-${asset.assetId}.mp4`);
      const takes = assets.filter((asset) => !made(asset));
      const lengths = takes.map((asset) =>
        asset.durationFrames && asset.fps ? asset.durationFrames / asset.fps : null,
      );
      return {
        projectId: project.projectId,
        name: project.name,
        takes: takes.length,
        recordedSeconds: lengths.every((length) => length !== null)
          ? lengths.reduce<number>((total, length) => total + (length ?? 0), 0)
          : null,
        exports: assets.filter(made).length,
      };
    }),
  );
}

/**
 * Upload one video into a project. `onProgress` hears the share of the file
 * sent so far, from 0 to 1. Resolves with the new asset id once it is ready.
 */
export async function uploadPhoneVideo(
  token: string,
  projectId: string,
  file: File,
  onProgress?: (sent: number) => void,
  onReserved?: () => void,
): Promise<string> {
  const contentType =
    file.type || (file.name.toLowerCase().endsWith(".mov") ? "video/quicktime" : "video/mp4");
  return uploadFile(token, projectId, file, contentType, onProgress, onReserved);
}

/**
 * Upload a picture or a sound file into a project, for an image or audio item.
 * It is not a take: it joins no cut and does not count as footage.
 */
export async function uploadMedia(
  token: string,
  projectId: string,
  file: File,
  kind: "image" | "audio",
  onProgress?: (sent: number) => void,
): Promise<string> {
  if (!file.type.startsWith(`${kind}/`)) {
    throw new Error(`${file.name} is not ${kind === "image" ? "a picture" : "a sound file"}.`);
  }
  return uploadFile(token, projectId, file, file.type, onProgress);
}

async function uploadFile(
  token: string,
  projectId: string,
  file: File,
  contentType: string,
  onProgress?: (sent: number) => void,
  onReserved?: () => void,
): Promise<string> {
  const client = authedClient(token);
  const created = (await client.call("create_upload", {
    projectId,
    filename: file.name,
    sizeBytes: file.size,
    contentType,
  })) as { assetId: string; uploadUrl: string };
  // The project now holds this video's place in the order; later files can reserve theirs.
  onReserved?.();
  await new Promise<void>((resolve, reject) => {
    // fetch() cannot report upload progress; XMLHttpRequest can.
    const request = new XMLHttpRequest();
    request.open("PUT", created.uploadUrl);
    request.setRequestHeader("content-type", contentType);
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(event.loaded / event.total);
      }
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`${file.name} was refused by the server.`));
    request.onerror = () =>
      reject(new Error(`${file.name} could not be sent. Is the API running?`));
    request.send(file);
  });
  await client.call("complete_upload", { assetId: created.assetId });
  onProgress?.(1);
  return created.assetId;
}

/** The address AI clients connect to. */
export function mcpUrl(): string {
  return new URL("/mcp", apiOrigin()).toString();
}

/** A new API key for an AI client. The token is only ever shown here, once. */
export async function createApiKey(token: string): Promise<string> {
  const created = (await authedClient(token).request("POST", "/v1/keys", {})) as {
    token: string;
  };
  return created.token;
}

export type ProjectSummary = { readonly projectId: string; readonly name: string };

export async function listProjects(token: string): Promise<ProjectSummary[]> {
  const listed = (await authedClient(token).call("list_projects", { limit: 100 })) as {
    projects: ProjectSummary[];
  };
  return listed.projects;
}

export async function createProject(token: string, name: string): Promise<ProjectSummary> {
  const created = (await authedClient(token).call("create_project", { name })) as {
    projectId: string;
  };
  return { projectId: created.projectId, name };
}

export type ProjectVideo = {
  readonly assetId: string;
  readonly filename: string;
  readonly status: string;
};

/** The videos uploaded into a project, oldest first. Renders and cuts are left out. */
export async function listUploads(token: string, projectId: string): Promise<ProjectVideo[]> {
  const listed = (await authedClient(token).call("list_assets", {
    projectId,
    kind: "video",
  })) as { assets: ProjectVideo[] };
  return listed.assets.filter(
    (asset) =>
      !["trim", "join", "cut"].some((role) => asset.filename === `${role}-${asset.assetId}.mp4`),
  );
}

export type AuthorizationRequest = {
  readonly clientName: string;
  readonly redirectHost: string;
  readonly permissions: readonly string[];
};

/** An API error that keeps its HTTP status, so a page can tell an expired sign-in apart. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function apiJson<T>(
  method: "GET" | "POST" | "DELETE",
  path: string,
  options: { readonly token?: string; readonly body?: unknown } = {},
): Promise<T> {
  const response = await fetch(new URL(path, apiOrigin()), {
    method,
    headers: {
      ...(options.token ? { authorization: `Bearer ${currentToken(options.token)}` } : {}),
      ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const parsed = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  if (!response.ok) {
    throw new ApiError(
      parsed.error?.message ?? "The request could not be completed.",
      response.status,
    );
  }
  return parsed as T;
}

/** What an app asking to connect wants, from the signed request in the consent link. */
export function describeAuthorization(request: string): Promise<AuthorizationRequest> {
  return apiJson("GET", `/v1/oauth/request?request=${encodeURIComponent(request)}`);
}

/** Allow the app. Returns where to send the browser: back to the app, with a code. */
export async function approveAuthorization(token: string, request: string): Promise<string> {
  return (
    await apiJson<{ redirect: string }>("POST", "/v1/oauth/approve", { token, body: { request } })
  ).redirect;
}

export async function denyAuthorization(request: string): Promise<string> {
  return (await apiJson<{ redirect: string }>("POST", "/v1/oauth/deny", { body: { request } }))
    .redirect;
}

export type Connection = {
  readonly clientId: string;
  readonly name: string;
  readonly connectedAt: string;
  readonly lastUsedAt: string | null;
};

export async function listConnections(token: string): Promise<Connection[]> {
  return (await apiJson<{ connections: Connection[] }>("GET", "/v1/connections", { token }))
    .connections;
}

export async function disconnectApp(token: string, clientId: string): Promise<void> {
  await apiJson("DELETE", `/v1/connections/${encodeURIComponent(clientId)}`, { token });
}

/**
 * Whether the API still accepts this sign-in: true or false, or null when the
 * API cannot be reached (then nothing is decided).
 */
export async function signInIsValid(token: string): Promise<boolean | null> {
  try {
    const response = await fetch(new URL("/v1/whoami", apiOrigin()), {
      headers: { authorization: `Bearer ${currentToken(token)}` },
    });
    if (response.status === 401) {
      return false;
    }
    return response.ok ? true : null;
  } catch {
    return null;
  }
}

export type EditorWord = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
  /** Part of an attempt the rough cut dropped because the speaker said it again. */
  readonly retake?: boolean;
};

export type EditorSource = {
  readonly id: string;
  readonly assetId: string;
  readonly filename: string;
  readonly durationSeconds: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly fps: number | null;
  readonly hasAudio: boolean;
  /** Plays and seeks without a sign-in header, so a video element can use it. */
  readonly mediaUrl: string;
  readonly words: readonly EditorWord[] | null;
};

export type EditorClip = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
  /** Playback speed; left out at 1. */
  readonly speed?: number;
};

export type EditorState = {
  readonly projectId: string;
  readonly name: string;
  readonly revision: number;
  readonly transcribes: boolean;
  /**
   * Whether a language model reads the transcripts for the rough cut: it drops
   * retakes across takes and puts the pieces in story order.
   */
  readonly readsStory: boolean;
  readonly sources: readonly EditorSource[];
  readonly clips: readonly EditorClip[];
  /** Layer tracks over the cut, in layer order (ADR 0046), pinned to source time. */
  readonly tracks: readonly LayerTrack[];
  /** Pictures and sound files uploaded to the project, for image and audio items. */
  readonly media: readonly EditorMedia[];
};

export type EditorMedia = {
  readonly assetId: string;
  readonly kind: "image" | "audio";
  readonly filename: string;
  /** A signed link to the file. */
  readonly url: string;
};

/**
 * Where a project's first pass stands: the rough cut of every video that still
 * plays in full, which the server runs in the background before the editor opens.
 */
export type Preparation = (
  | {
      readonly state: "ready";
      /** The rough cut's reply, once, right after it ran. */
      readonly reply: string | null;
    }
  | { readonly state: "cutting"; readonly videos: number; readonly startedAt: string }
  | { readonly state: "failed"; readonly message: string }
) & {
  /** Whether filler words are found, and whether a language model drops retakes and orders the story. */
  readonly transcribes: boolean;
  readonly readsStory: boolean;
};

/** Start the first pass on the project's new videos, unless it is running. Returns at once. */
export function prepareProject(token: string, projectId: string): Promise<Preparation> {
  return withSignIn(
    apiJson("POST", `/v1/projects/${encodeURIComponent(projectId)}/prepare`, { token, body: {} }),
  );
}

/** How the project's first pass stands. */
export function preparation(token: string, projectId: string): Promise<Preparation> {
  return withSignIn(
    apiJson("GET", `/v1/projects/${encodeURIComponent(projectId)}/prepare`, { token }),
  );
}

/** A project's videos and its cut. Opening it adds new uploads to the end of the cut. */
export function fetchEditor(token: string, projectId: string): Promise<EditorState> {
  return withSignIn(
    apiJson("GET", `/v1/projects/${encodeURIComponent(projectId)}/editor`, { token }),
  );
}

/** A video's waveform: `perSecond` values a second, 0 to 255. */
export async function fetchPeaks(
  token: string,
  projectId: string,
  sourceId: string,
): Promise<{ readonly perSecond: number; readonly values: Uint8Array }> {
  const body = await apiJson<{ perSecond: number; peaks: string }>(
    "GET",
    `/v1/projects/${encodeURIComponent(projectId)}/sources/${encodeURIComponent(sourceId)}/peaks`,
    { token },
  );
  const binary = atob(body.peaks);
  const values = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    values[index] = binary.charCodeAt(index);
  }
  return { perSecond: body.perSecond, values };
}

export type Filmstrip = {
  /** The source time each tile shows, in tile order; a tile stands for its time until the next. */
  readonly times: readonly number[];
  readonly columns: number;
  readonly tileWidth: number;
  readonly tileHeight: number;
  readonly image: HTMLImageElement;
};

/** Thumbnails along a video, in one decoded image, for the timeline's video track. */
export async function fetchFilmstrip(
  token: string,
  projectId: string,
  sourceId: string,
): Promise<Filmstrip> {
  const body = await apiJson<Omit<Filmstrip, "image"> & { jpeg: string }>(
    "GET",
    `/v1/projects/${encodeURIComponent(projectId)}/sources/${encodeURIComponent(sourceId)}/filmstrip`,
    { token },
  );
  const image = new Image();
  image.src = `data:image/jpeg;base64,${body.jpeg}`;
  await image.decode();
  return {
    times: body.times,
    columns: body.columns,
    tileWidth: body.tileWidth,
    tileHeight: body.tileHeight,
    image,
  };
}

type ToolReply = {
  readonly text: string;
  readonly isError?: boolean;
  readonly render?: {
    readonly url: string;
    readonly filename: string;
    readonly durationSeconds: number;
    readonly revision: number;
  };
};

/** Run one of the editing tools agents use, on a project. */
async function runTool(
  token: string,
  projectId: string,
  tool: string,
  input: Record<string, unknown>,
): Promise<ToolReply> {
  const reply = await withSignIn(
    apiJson<ToolReply>(
      "POST",
      `/v1/projects/${encodeURIComponent(projectId)}/edit/${encodeURIComponent(tool)}`,
      { token, body: input },
    ),
  );
  if (reply.isError) {
    throw new Error(reply.text.replace(/^Refused: /, ""));
  }
  return reply;
}

/** What the rough cut's language model made of the takes, when one read them. */
export type StoryNote = {
  /** What the video tells the viewer. */
  readonly summary: string | null;
  /** What was moved and why, or that the recorded order stays. */
  readonly order: string | null;
  /** Why the model did not read the takes, when it failed. */
  readonly failure: string | null;
};

/** The story lines of a rough cut's reply. */
export function storyNote(text: string): StoryNote {
  const lines = text.split("\n");
  const after = (prefix: string) =>
    lines
      .find((line) => line.startsWith(prefix))
      ?.slice(prefix.length)
      .trim() || null;
  return {
    summary: after("What it says: "),
    order: after("Order: "),
    failure:
      lines.find((line) => line.startsWith("The language model did not read the story")) ?? null,
  };
}

/** One change the editor saves: the whole cut, a whole layer track, or a track's removal. */
export type EditorEdit =
  | { readonly op: "set_clips"; readonly clips: readonly EditorClip[] }
  | {
      readonly op: "set_track";
      readonly track: {
        readonly id: string;
        readonly name: string;
        readonly items: readonly LayerItem[];
      };
    }
  | { readonly op: "remove_track"; readonly trackId: string };

/** Save changes to the cut and its layers as one revision. */
export async function saveEdits(
  token: string,
  projectId: string,
  edits: readonly EditorEdit[],
): Promise<void> {
  await runTool(token, projectId, "edit_timeline", { edits });
}

export type ExportedVideo = NonNullable<ToolReply["render"]>;

/**
 * Render the cut to an mp4 on the server. The link plays it; add download=1
 * to save it. `size` caps the short side of the picture.
 */
export async function exportCut(
  token: string,
  projectId: string,
  size: "720p" | "1080p" | "source",
): Promise<ExportedVideo> {
  const reply = await runTool(token, projectId, "render", { size });
  if (!reply.render) {
    throw new Error("The render did not return a video.");
  }
  return reply.render;
}

/** A 401 means the API no longer knows this sign-in, for example after a local restart. */
async function withSignIn<T>(request: Promise<T>): Promise<T> {
  try {
    return await request;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      writeSession(null);
      throw new Error("Your sign-in expired. Sign in again.");
    }
    throw error;
  }
}
