// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RetakeFinder, SpeechService } from "@invook/ai-models";
import {
  InvookError,
  isMadeVideo,
  labelSpeech,
  readCutVideo,
  readEditing,
  saveEditing,
  saveRenderedCut,
  type Platform,
  type RetakeCut,
  type SpeechToken,
  type Transcript,
} from "@invook/core";
import {
  MediaWorkspace,
  createAnalysisCache,
  type EditingTool,
  type MediaSource,
} from "@invook/editor";
import type { Principal } from "@invook/ports";
import {
  createPartCache,
  createProcessFfmpegRunner,
  speechWavFile,
  type PartCache,
  type FfmpegRunner,
  type MediaInfo,
} from "@invook/renderer";
import type { AssetRecord, Permission, ProjectEditing } from "@invook/schema";

/** Reading a project needs projects:read; changing the cut or rendering also needs the write grants. */
export function requireEditingPermission(principal: Principal, tool: EditingTool): void {
  const needed: readonly Permission[] = tool.readOnly
    ? ["projects:read"]
    : ["projects:read", "projects:write", "assets:write"];
  const missing = needed.filter((permission) => !principal.permissions.includes(permission));
  if (missing.length > 0) {
    throw new InvookError("E_FORBIDDEN", `${tool.name} needs the ${missing.join(", ")} permission`);
  }
}

export type ProjectWorkspacesOptions = {
  readonly speech: SpeechService | null;
  /** Reads transcripts for retakes; null when no language model is configured. */
  readonly retakes?: RetakeFinder | null;
  /** A link where the user can watch and download a stored video without signing in. */
  readonly watchUrl: (assetId: string) => string;
  /** The page where the user uploads a video into a project from a browser. */
  readonly uploadPage: (projectId: string) => string;
  readonly runner?: FfmpegRunner;
  readonly workRoot?: string;
};

/**
 * Editing workspaces for hosted projects, opened per tool call. A project's
 * uploads are its sources, under ids that never change (s1, s2, ...). The
 * timeline is saved in the project document, transcripts beside each upload
 * in storage, and renders in the project's library. Uploads are copied to a
 * local folder once, because ffmpeg reads files.
 */
export class ProjectWorkspaces {
  private readonly runner: FfmpegRunner;
  private readonly workRoot: string;
  private readonly analysis = createAnalysisCache();
  private readonly probes = new Map<string, MediaInfo>();
  private readonly copies = new Map<string, Promise<string>>();
  /** Rendered parts per project, so a second export only renders what changed. */
  private readonly partCaches = new Map<string, PartCache>();

  constructor(private readonly options: ProjectWorkspacesOptions) {
    this.runner = options.runner ?? createProcessFfmpegRunner();
    this.workRoot = options.workRoot ?? join(tmpdir(), "invook-projects");
  }

  canTranscribe(): boolean {
    return this.options.speech !== null;
  }

  canFindRetakes(): boolean {
    return this.canTranscribe() && Boolean(this.options.retakes);
  }

  async open(platform: Platform, principal: Principal, projectId: string): Promise<MediaWorkspace> {
    const state = await readEditing(platform, principal, projectId);
    const uploads = (await platform.assets.list({ projectId, kind: "video" }))
      .filter((asset) => asset.status === "ready" && asset.originalKey && !isMadeVideo(asset))
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const sources: ProjectEditing["sources"][number][] = state.editing.sources.filter((entry) =>
      uploads.some((asset) => asset.id === entry.assetId),
    );
    let revision = state.revision;
    const speech = this.options.speech;
    const retakes = this.options.retakes ?? null;
    const workspace = new MediaWorkspace({
      runner: this.runner,
      workDir: join(this.workRoot, safeName(projectId), "renders"),
      partCache: this.partCache(projectId),
      timeline: state.editing.timeline,
      analysisCache: this.analysis,
      noSourcesHint: `Ask the user to upload a video at ${this.options.uploadPage(projectId)} and say when it is done, then call list_sources again.`,
      transcribe: speech ? (source) => this.transcript(platform, principal, speech, source) : null,
      findRetakes: retakes
        ? (source, words) => this.retakes(platform, principal, retakes, source, words)
        : null,
      onTimeline: async (timeline) => {
        const saved = await saveEditing(platform, principal, {
          projectId,
          expectedRevision: revision,
          editing: { sources: [...sources], timeline },
        });
        revision = saved.revision;
      },
      publish: async (render) => {
        const first = render.sources.find((item) => item.assetId)?.assetId;
        if (!first) {
          throw new Error("There is no upload to save the cut beside.");
        }
        const stored = await saveRenderedCut(platform, principal, {
          sourceAssetId: first,
          bytes: new Uint8Array(await readFile(render.path)),
          info: render.info,
        });
        return {
          url: this.options.watchUrl(stored.assetId),
          filename: stored.filename,
          durationSeconds: stored.durationSeconds,
          revision: render.revision,
          assetId: stored.assetId,
        };
      },
    });
    for (const entry of sources) {
      const asset = uploads.find((item) => item.id === entry.assetId)!;
      await this.add(platform, principal, workspace, asset, entry.id, false);
    }
    let next = sources.reduce((highest, entry) => Math.max(highest, sourceNumber(entry.id)), 0) + 1;
    for (const asset of uploads) {
      if (sources.some((entry) => entry.assetId === asset.id)) {
        continue;
      }
      const id = `s${next}`;
      next += 1;
      sources.push({ id, assetId: asset.id });
      // Adding a new upload appends it to the timeline, which saves the new source list.
      await this.add(platform, principal, workspace, asset, id, true);
    }
    return workspace;
  }

  private async add(
    platform: Platform,
    principal: Principal,
    workspace: MediaWorkspace,
    asset: AssetRecord,
    id: string,
    append: boolean,
  ): Promise<void> {
    const path = await this.localCopy(platform, principal, asset);
    const known = this.probes.get(asset.id);
    const added = await workspace.addSource({
      path,
      filename: asset.filename,
      assetId: asset.id,
      id,
      append,
      ...(known ? { info: known } : {}),
    });
    this.probes.set(asset.id, added.info);
  }

  private partCache(projectId: string): PartCache {
    let cache = this.partCaches.get(projectId);
    if (!cache) {
      cache = createPartCache(join(this.workRoot, safeName(projectId), "parts"));
      this.partCaches.set(projectId, cache);
    }
    return cache;
  }

  /** The upload as a local file, copied from storage the first time it is needed. */
  private localCopy(platform: Platform, principal: Principal, asset: AssetRecord): Promise<string> {
    return this.copyOnce(
      asset,
      async () => (await readCutVideo(platform, principal, asset.id)).bytes,
    );
  }

  /**
   * A stored video as a local file, for streaming it to a player with byte
   * ranges. The caller has already checked that the request may read it.
   */
  mediaFile(platform: Platform, asset: AssetRecord): Promise<string> {
    return this.copyOnce(asset, async () => {
      const stored = asset.originalKey ? await platform.blobs.get(asset.originalKey) : null;
      if (!stored) {
        throw new InvookError("E_NOT_FOUND", "The video is gone");
      }
      return stored.body;
    });
  }

  /** A link that plays a stored video, with seeking, without signing in. */
  mediaUrl(assetId: string): string {
    return this.options.watchUrl(assetId);
  }

  /**
   * Word times already made for an upload, without asking the speech service,
   * each marked when it is filler or part of a retake found earlier.
   */
  async storedWords(platform: Platform, asset: AssetRecord): Promise<SpeechToken[] | null> {
    const stored = await platform.blobs.get(transcriptKey(asset));
    if (!stored) {
      return null;
    }
    const transcript = JSON.parse(new TextDecoder().decode(stored.body)) as Transcript;
    const found = await platform.blobs.get(retakesKey(asset));
    const cuts = found ? (readJson<StoredRetakes>(found.body)?.cuts ?? []) : [];
    return labelSpeech(transcript, cuts);
  }

  private copyOnce(asset: AssetRecord, load: () => Promise<Uint8Array>): Promise<string> {
    const extension = asset.contentType === "video/quicktime" ? ".mov" : ".mp4";
    const path = join(this.workRoot, "sources", `${safeName(asset.id)}${extension}`);
    let pending = this.copies.get(path);
    if (!pending) {
      pending = (async () => {
        const existing = await stat(path).catch(() => null);
        if (existing && existing.size > 0) {
          return path;
        }
        const bytes = await load();
        await mkdir(join(this.workRoot, "sources"), { recursive: true });
        const partial = `${path}.${process.pid}.${Date.now()}.part`;
        await writeFile(partial, bytes);
        await rename(partial, path);
        return path;
      })();
      pending.catch(() => this.copies.delete(path));
      this.copies.set(path, pending);
    }
    return pending;
  }

  /** Retakes in an upload, kept in storage so a model reads each transcript once. */
  private async retakes(
    platform: Platform,
    principal: Principal,
    finder: RetakeFinder,
    source: MediaSource,
    words: readonly SpeechToken[],
  ): Promise<readonly RetakeCut[]> {
    const asset = source.assetId ? await platform.assets.get(source.assetId) : null;
    if (!asset || asset.ownerId !== principal.userId) {
      return finder.find(words);
    }
    const key = retakesKey(asset);
    const stored = await platform.blobs.get(key);
    const known = stored ? readJson<StoredRetakes>(stored.body) : null;
    if (known && known.model === finder.model && known.words === words.length) {
      return known.cuts;
    }
    const cuts = await finder.find(words);
    const record: StoredRetakes = { model: finder.model, words: words.length, cuts };
    await platform.blobs.put(
      key,
      new TextEncoder().encode(JSON.stringify(record)),
      "application/json",
    );
    return cuts;
  }

  /** Word times for an upload, kept in storage so a file is only ever transcribed once. */
  private async transcript(
    platform: Platform,
    principal: Principal,
    speech: SpeechService,
    source: MediaSource,
  ): Promise<Transcript> {
    if (!source.assetId) {
      return speech.transcribe(await speechWavFile(this.runner, source.path));
    }
    const asset = await platform.assets.get(source.assetId);
    if (!asset || asset.ownerId !== principal.userId) {
      throw new Error(`${source.id} is no longer in this project.`);
    }
    const key = transcriptKey(asset);
    const stored = await platform.blobs.get(key);
    if (stored) {
      return JSON.parse(new TextDecoder().decode(stored.body)) as Transcript;
    }
    const transcript = await speech.transcribe(await speechWavFile(this.runner, source.path));
    await platform.blobs.put(
      key,
      new TextEncoder().encode(JSON.stringify(transcript)),
      "application/json",
    );
    return transcript;
  }
}

type StoredRetakes = {
  readonly model: string;
  /** How many words the model read, so a new transcript is read again. */
  readonly words: number;
  readonly cuts: readonly RetakeCut[];
};

function retakesKey(asset: AssetRecord): string {
  return `assets/${asset.projectId}/${asset.id}/retakes.json`;
}

function readJson<T>(body: Uint8Array): T | null {
  try {
    return JSON.parse(new TextDecoder().decode(body)) as T;
  } catch {
    return null;
  }
}

function transcriptKey(asset: AssetRecord): string {
  return `assets/${asset.projectId}/${asset.id}/transcript.json`;
}

function sourceNumber(id: string): number {
  const match = /^s(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100);
}
