// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { type Platform } from "@invook/core";
import { editingTool, type EditorWorkspace } from "@invook/editor";
import type { Principal } from "@invook/ports";
import { videoClips } from "@invook/schema";
import { elapsed, errorFields, type Logger } from "./log.js";
import type { ProjectWorkspaces } from "./project-workspaces.js";

/**
 * Where a project's first pass stands: the rough cut of every video that
 * still plays in full, run on the server so the editor opens on a finished
 * cut and the person may close the page while it runs.
 */
export type Preparation =
  | {
      readonly state: "ready";
      /** The rough cut's reply, with the story note, the first time the cut is read after it ran. */
      readonly reply: string | null;
    }
  | {
      readonly state: "cutting";
      /** How many videos are being cut. */
      readonly videos: number;
      readonly startedAt: string;
    }
  | { readonly state: "failed"; readonly message: string };

/** A video that still plays in full is one clip from its start to its end. */
const FULL_SLACK_SECONDS = 0.05;

/**
 * Runs each project's first pass in the background, one at a time per
 * project, and remembers how it went. The record lives in this process, like
 * the projects' workspaces; a restart forgets a pass that was running, and
 * the next visit starts it again.
 */
export class Preparations {
  private readonly jobs = new Map<string, Preparation>();
  /** Starts still opening their workspace, so two at once start one pass. */
  private readonly starting = new Map<string, Promise<Preparation>>();

  constructor(
    private readonly workspaces: Pick<ProjectWorkspaces, "open"> & {
      readonly previews: Pick<ProjectWorkspaces["previews"], "get">;
    },
    private readonly log: Logger,
    private readonly cut: CutVideos = roughCut,
  ) {}

  /**
   * Start the rough cut of every video in the project that still plays in
   * full, unless one is already running. A failed pass starts again.
   */
  start(platform: Platform, principal: Principal, projectId: string): Promise<Preparation> {
    const known = this.jobs.get(projectId);
    if (known?.state === "cutting") {
      return Promise.resolve(known);
    }
    const pending = this.starting.get(projectId);
    if (pending) {
      return pending;
    }
    const begun = this.begin(platform, principal, projectId).finally(() =>
      this.starting.delete(projectId),
    );
    this.starting.set(projectId, begun);
    return begun;
  }

  private async begin(
    platform: Platform,
    principal: Principal,
    projectId: string,
  ): Promise<Preparation> {
    const workspace = await this.workspaces.open(platform, principal, projectId);
    const uncut = uncutSources(workspace);
    for (const source of workspace.sources()) {
      if (source.assetId && uncut.includes(source.id)) {
        // Local playback and the cut do not wait on the remote preview encoder.
        void this.workspaces.previews.get(
          platform.blobs,
          projectId,
          source.assetId,
          async () => source.path,
        );
      }
    }
    if (uncut.length === 0) {
      return this.take(projectId);
    }
    const job: Preparation = {
      state: "cutting",
      videos: uncut.length,
      startedAt: new Date().toISOString(),
    };
    this.jobs.set(projectId, job);
    const started = performance.now();
    this.log.info("prepare.start", { projectId, videos: uncut.length });
    void this.cut(workspace, uncut, uncut.length === workspace.sources().length).then(
      (reply) => {
        this.jobs.set(projectId, { state: "ready", reply });
        this.log.info("prepare.done", { projectId, videos: uncut.length, ms: elapsed(started) });
      },
      (error: unknown) => {
        this.jobs.set(projectId, {
          state: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
        this.log.error("prepare.failed", {
          projectId,
          videos: uncut.length,
          ms: elapsed(started),
          ...errorFields(error),
        });
      },
    );
    return job;
  }

  /** How the project's pass stands. A finished pass's reply is handed out once. */
  status(projectId: string): Preparation {
    const known = this.jobs.get(projectId);
    return known?.state === "ready"
      ? this.take(projectId)
      : (known ?? { state: "ready", reply: null });
  }

  private take(projectId: string): Preparation {
    const known = this.jobs.get(projectId);
    if (known?.state === "ready") {
      this.jobs.delete(projectId);
      return known;
    }
    return { state: "ready", reply: null };
  }
}

/** Cuts some of a workspace's videos, or every one when `all` is set; resolves with what it said. */
export type CutVideos = (
  workspace: EditorWorkspace,
  sourceIds: readonly string[],
  all: boolean,
) => Promise<string | null>;

/**
 * Cut the videos with the agents' rough_cut tool. Every video at once when
 * all are new, so the language model reads every take together and puts them
 * in story order; otherwise each new one on its own.
 */
const roughCut: CutVideos = async (workspace, sourceIds, all) => {
  const tool = editingTool("rough_cut");
  if (!tool) {
    throw new Error("The rough cut tool is missing.");
  }
  const replies: string[] = [];
  for (const input of all ? [{}] : sourceIds.map((sourceId) => ({ sourceId }))) {
    const result = await tool.run(workspace, input);
    if (result.isError) {
      throw new Error(result.text.replace(/^Refused: /, ""));
    }
    replies.push(result.text);
  }
  return replies.join("\n\n") || null;
};

/** The project's videos that still play in full, so no rough cut has run on them. */
export function uncutSources(workspace: EditorWorkspace): string[] {
  const sources = workspace.sources();
  if (sources.length === 0) {
    return [];
  }
  const clips = videoClips(workspace.timeline());
  return sources
    .filter((source) => {
      const own = clips.filter((clip) => clip.sourceId === source.id);
      const only = own[0];
      return (
        own.length === 1 &&
        only !== undefined &&
        only.in <= 0.001 &&
        only.out >= source.durationSeconds - FULL_SLACK_SECONDS
      );
    })
    .map((source) => source.id);
}
