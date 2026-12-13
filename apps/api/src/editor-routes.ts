// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import type { Context, Hono } from "hono";
import { getProject, InvookError, type Platform } from "@invook/core";
import { PEAKS_PER_SECOND, editingTool } from "@invook/editor";
import type { Principal } from "@invook/ports";
import { layerTracks, videoClips, type LayerTrack } from "@invook/schema";
import type { Preparations } from "./preparations.js";
import { requireEditingPermission, type ProjectWorkspaces } from "./project-workspaces.js";

/** One video in the editor, with a link the browser can play and seek. */
export type EditorSource = {
  readonly id: string;
  readonly assetId: string;
  readonly filename: string;
  readonly durationSeconds: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly fps: number | null;
  readonly hasAudio: boolean;
  readonly mediaUrl: string;
  readonly previewUrl: string;
  readonly videoCodec: string | null;
  /** Word times already made for this video, each marked when it is filler; null before any. */
  readonly words:
    | readonly {
        readonly text: string;
        readonly start: number;
        readonly end: number;
        readonly filler: boolean;
        /** Part of an attempt the rough cut dropped as a retake, in this take or another. */
        readonly retake?: boolean;
      }[]
    | null;
};

/** What the web editor needs to draw a project: its videos and the cut. */
export type EditorState = {
  readonly projectId: string;
  readonly name: string;
  /** The timeline revision the clips are from. */
  readonly revision: number;
  /** Whether the server can make word times. Without them cuts come from the sound level. */
  readonly transcribes: boolean;
  /**
   * Whether a language model reads the transcripts for the rough cut: it drops
   * retakes across takes and puts the pieces in story order.
   */
  readonly readsStory: boolean;
  readonly sources: readonly EditorSource[];
  readonly clips: readonly {
    readonly sourceId: string;
    readonly in: number;
    readonly out: number;
    /** Playback speed; left out at 1. */
    readonly speed?: number;
  }[];
  /** Layer tracks over the cut, in layer order (ADR 0046), pinned to source time. */
  readonly tracks: readonly LayerTrack[];
  /** Pictures and sound files uploaded to the project, for image and audio items. */
  readonly media: readonly EditorMedia[];
};

export type EditorMedia = {
  readonly assetId: string;
  readonly kind: "image" | "audio";
  readonly filename: string;
  /** A signed link to the file that works without signing in, like a source's. */
  readonly url: string;
};

function requireRead(principal: Principal): void {
  if (!principal.permissions.includes("projects:read")) {
    throw new InvookError("E_FORBIDDEN", "The editor needs the projects:read permission");
  }
}

/**
 * The web editor's reads. Changes to the cut go through the editing tools at
 * POST /v1/projects/:projectId/edit/:tool, the same tools agents use.
 */
export function editorRoutes(
  app: Hono,
  deps: {
    readonly use: (actor: { readonly kind: "user"; readonly userId: string }) => Platform;
    readonly session: (header: string | undefined) => Promise<Principal | null>;
    readonly unauthorized: (context: Context) => Response;
    readonly fail: (context: Context, error: unknown) => Response;
    readonly workspaces: ProjectWorkspaces;
    readonly preparations: Preparations;
  },
): void {
  const { use, session, unauthorized, fail, workspaces, preparations } = deps;

  /** What the first pass does here, so the waiting page can say so. */
  const passSteps = () => ({
    transcribes: workspaces.canTranscribe(),
    readsStory: workspaces.canReadStory(),
  });

  // The first pass: start the rough cut of every video that still plays in
  // full, in the background, so the editor opens on a finished cut.
  app.post("/v1/projects/:projectId/prepare", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return unauthorized(context);
    }
    try {
      const tool = editingTool("rough_cut");
      if (!tool) {
        throw new InvookError("E_NOT_FOUND", "There is no rough cut tool");
      }
      requireEditingPermission(principal, tool);
      const platform = use({ kind: "user", userId: principal.userId });
      const projectId = context.req.param("projectId");
      const preparation = await preparations.start(platform, principal, projectId);
      return context.json({ ...preparation, ...passSteps() });
    } catch (error) {
      return fail(context, error);
    }
  });

  app.get("/v1/projects/:projectId/prepare", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return unauthorized(context);
    }
    try {
      requireRead(principal);
      const platform = use({ kind: "user", userId: principal.userId });
      const projectId = context.req.param("projectId");
      // Only the project's owner hears how its pass stands.
      await getProject(platform, principal, { projectId });
      return context.json({ ...preparations.status(projectId), ...passSteps() });
    } catch (error) {
      return fail(context, error);
    }
  });

  app.get("/v1/projects/:projectId/editor", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return unauthorized(context);
    }
    try {
      requireRead(principal);
      const platform = use({ kind: "user", userId: principal.userId });
      const projectId = context.req.param("projectId");
      const project = await getProject(platform, principal, { projectId });
      const workspace = await workspaces.open(platform, principal, projectId);
      const sources: EditorSource[] = [];
      for (const source of workspace.sources()) {
        const asset = source.assetId ? await platform.assets.get(source.assetId) : null;
        if (!asset) {
          continue;
        }
        const mediaUrl = workspaces.mediaUrl(asset.id);
        const preview = new URL(mediaUrl);
        preview.searchParams.set("preview", "1");
        sources.push({
          id: source.id,
          assetId: asset.id,
          filename: source.filename,
          durationSeconds: source.durationSeconds,
          width: source.width,
          height: source.height,
          fps: source.info.fps,
          hasAudio: source.hasAudio,
          mediaUrl,
          previewUrl: preview.toString(),
          videoCodec: source.info.videoCodec ?? null,
          words: await workspaces.storedWords(platform, asset, source.id),
        });
      }
      const media: EditorMedia[] = [];
      for (const kind of ["image", "audio"] as const) {
        for (const asset of await platform.assets.list({ projectId, kind })) {
          if (asset.status === "ready" && asset.originalKey) {
            media.push({
              assetId: asset.id,
              kind,
              filename: asset.filename,
              url: workspaces.mediaUrl(asset.id),
            });
          }
        }
      }
      const timeline = workspace.hasTimeline() ? workspace.timeline() : null;
      const state: EditorState = {
        projectId,
        name: project.name,
        revision: timeline?.revision ?? 0,
        transcribes: workspaces.canTranscribe(),
        readsStory: workspaces.canReadStory(),
        sources,
        clips: timeline
          ? videoClips(timeline).map((clip) => ({
              sourceId: clip.sourceId,
              in: clip.in,
              out: clip.out,
              ...(clip.speed === undefined ? {} : { speed: clip.speed }),
            }))
          : [],
        tracks: timeline ? layerTracks(timeline) : [],
        media,
      };
      return context.json(state);
    } catch (error) {
      return fail(context, error);
    }
  });

  app.get("/v1/projects/:projectId/sources/:sourceId/peaks", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return unauthorized(context);
    }
    try {
      requireRead(principal);
      const platform = use({ kind: "user", userId: principal.userId });
      const workspace = await workspaces.open(platform, principal, context.req.param("projectId"));
      const peaks = await workspace.peaks(context.req.param("sourceId"));
      return context.json(
        { perSecond: PEAKS_PER_SECOND, peaks: Buffer.from(peaks).toString("base64") },
        200,
        { "cache-control": "private, max-age=3600" },
      );
    } catch (error) {
      if (error instanceof Error && error.name === "TimelineEditError") {
        return fail(context, new InvookError("E_NOT_FOUND", error.message));
      }
      return fail(context, error);
    }
  });

  app.get("/v1/projects/:projectId/sources/:sourceId/filmstrip", async (context) => {
    const principal = await session(context.req.header("authorization"));
    if (!principal) {
      return unauthorized(context);
    }
    try {
      requireRead(principal);
      const platform = use({ kind: "user", userId: principal.userId });
      const workspace = await workspaces.open(platform, principal, context.req.param("projectId"));
      const strip = await workspace.filmstrip(context.req.param("sourceId"));
      return context.json(
        {
          times: strip.times,
          columns: strip.columns,
          tileWidth: strip.tileWidth,
          tileHeight: strip.tileHeight,
          jpeg: Buffer.from(strip.jpeg).toString("base64"),
        },
        200,
        { "cache-control": "private, max-age=3600" },
      );
    } catch (error) {
      if (error instanceof Error && error.name === "TimelineEditError") {
        return fail(context, new InvookError("E_NOT_FOUND", error.message));
      }
      return fail(context, error);
    }
  });
}

/**
 * A file as an HTTP response that honours one byte range, so a video element
 * can seek without downloading the whole file first.
 */
export async function sendFile(
  path: string,
  range: string | undefined,
  headers: Readonly<Record<string, string>>,
): Promise<Response> {
  const size = (await stat(path)).size;
  const base = { ...headers, "accept-ranges": "bytes" };
  const wanted = range ? parseRange(range, size) : null;
  if (range && !wanted) {
    return new Response(null, {
      status: 416,
      headers: { ...base, "content-range": `bytes */${size}` },
    });
  }
  const start = wanted?.start ?? 0;
  const end = wanted?.end ?? size - 1;
  const body =
    size === 0
      ? null
      : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream<Uint8Array>);
  return new Response(body, {
    status: wanted ? 206 : 200,
    headers: {
      ...base,
      "content-length": String(size === 0 ? 0 : end - start + 1),
      ...(wanted ? { "content-range": `bytes ${start}-${end}/${size}` } : {}),
    },
  });
}

/** One `bytes=` range, clamped to the file; null when it cannot be served. */
export function parseRange(
  header: string,
  size: number,
): { readonly start: number; readonly end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match || size === 0) {
    return null;
  }
  const [, from, to] = match;
  if (from === "" && to === "") {
    return null;
  }
  if (from === "") {
    const suffix = Number(to);
    if (suffix === 0) {
      return null;
    }
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(from);
  const end = to === "" ? size - 1 : Math.min(Number(to), size - 1);
  if (start >= size || end < start) {
    return null;
  }
  return { start, end };
}
