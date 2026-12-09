// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { labelSpeech, type SpeechToken, type StoryPlan, type Transcript } from "@invook/core";
import {
  audioPeaks,
  contactSheet,
  detectScenes,
  detectSilences,
  extractFrame,
  filmstrip,
  probeMediaFile,
  renderClips,
  type FfmpegRunner,
  type Filmstrip,
  type MediaInfo,
  type PartCache,
  type RenderSize,
} from "@invook/renderer";
import { TimelineEditError, appendSource, videoClips, type Timeline } from "@invook/schema";
import type { EditorWorkspace, QuietSpan, RenderedCut, SourceVideo } from "./workspace.js";

export type MediaSource = SourceVideo & {
  readonly path: string;
  readonly info: MediaInfo;
  /** The stored asset this file came from, when it came from storage. */
  readonly assetId?: string;
};

/**
 * Silence, shot and waveform results keyed by file path. Pass one shared cache
 * to workspaces that are rebuilt per request, so the same file is analysed once.
 */
export type AnalysisCache = {
  readonly silences: Map<string, Promise<QuietSpan[]>>;
  readonly scenes: Map<string, Promise<number[]>>;
  readonly peaks: Map<string, Promise<Uint8Array>>;
  readonly filmstrips: Map<string, Promise<Filmstrip>>;
};

export function createAnalysisCache(): AnalysisCache {
  return { silences: new Map(), scenes: new Map(), peaks: new Map(), filmstrips: new Map() };
}

/** Waveform values per second of source time, for drawing a source's sound. */
export const PEAKS_PER_SECOND = 50;

/** The shortest drop in the sound found as a pause, so a cut without word times stays tight. */
const QUIET_SECONDS = 0.25;

export type MediaWorkspaceOptions = {
  readonly runner: FfmpegRunner;
  /** Folder for renders. It must exist or be creatable. */
  readonly workDir: string;
  /** Word times for a source, or null when no speech service is configured. */
  readonly transcribe: ((source: MediaSource) => Promise<Transcript>) | null;
  /**
   * Reads several sources' words together as an editor would, or null when no
   * language model is configured.
   */
  readonly readStory?:
    | ((
        recordings: readonly {
          readonly source: MediaSource;
          readonly words: readonly SpeechToken[];
        }[],
      ) => Promise<StoryPlan>)
    | null;
  /** Keeps a rendered file: stores it and says where the client can fetch it. */
  readonly publish: (render: {
    readonly path: string;
    readonly info: MediaInfo;
    readonly revision: number;
    readonly sources: readonly MediaSource[];
  }) => Promise<RenderedCut>;
  /** Rendered parts to reuse between renders; a render starts from nothing without it. */
  readonly partCache?: PartCache;
  /** Called after every timeline change, to persist it. */
  readonly onTimeline?: (timeline: Timeline) => Promise<void>;
  readonly timeline?: Timeline | null;
  /** How to add a video in this place, for when there is none yet. */
  readonly noSourcesHint?: string;
  readonly analysisCache?: AnalysisCache;
};

/**
 * The editor's workspace over files on disk and ffmpeg. Analysis results are
 * cached per source, so asking twice costs nothing. Sources are added as the
 * user adds them and play in that order until the agent rearranges them.
 */
export class MediaWorkspace implements EditorWorkspace {
  private readonly items: MediaSource[] = [];
  private current: Timeline | null;
  private readonly transcripts = new Map<string, Promise<Transcript>>();
  private readonly stories = new Map<string, Promise<StoryPlan>>();
  private readonly analysis: AnalysisCache;
  private renders = 0;
  private lastRender: RenderedCut | null = null;
  private lastRenderSize: RenderSize = "1080p";

  constructor(private readonly options: MediaWorkspaceOptions) {
    this.current = options.timeline ?? null;
    this.analysis = options.analysisCache ?? createAnalysisCache();
  }

  /** Probe a file and add it as the next source, at the end of the timeline. */
  async addSource(input: {
    readonly path: string;
    readonly filename: string;
    readonly assetId?: string;
    /** Reuse an id when restoring a saved workspace. */
    readonly id?: string;
    /** What a probe of this file already found, to skip probing it again. */
    readonly info?: MediaInfo;
    /**
     * False when restoring a source the saved timeline already accounts for,
     * so a source the agent took out of the cut stays out.
     */
    readonly append?: boolean;
  }): Promise<MediaSource> {
    const info = input.info ?? (await probeMediaFile(this.options.runner, input.path));
    const source: MediaSource = {
      id: input.id ?? `s${this.items.length + 1}`,
      filename: input.filename,
      durationSeconds: info.durationSeconds,
      width: info.width,
      height: info.height,
      hasAudio: info.hasAudio,
      path: input.path,
      info,
      ...(input.assetId ? { assetId: input.assetId } : {}),
    };
    this.items.push(source);
    const onTimeline = this.current
      ? videoClips(this.current).some((clip) => clip.sourceId === source.id)
      : false;
    if (!onTimeline && (input.append !== false || !this.current)) {
      await this.saveTimeline(appendSource(this.current, source));
    }
    return source;
  }

  sources(): readonly MediaSource[] {
    return this.items;
  }

  find(sourceId: string): MediaSource {
    const source = this.items.find((item) => item.id === sourceId);
    if (!source) {
      const ids = this.items.map((item) => item.id).join(", ") || "none yet";
      throw new TimelineEditError(`There is no source called ${sourceId}. Sources: ${ids}.`);
    }
    return source;
  }

  noSourcesHint(): string {
    return this.options.noSourcesHint ?? "Ask the user to add one.";
  }

  canTranscribe(): boolean {
    return this.options.transcribe !== null;
  }

  transcript(sourceId: string): Promise<Transcript> {
    const source = this.find(sourceId);
    const transcribe = this.options.transcribe;
    if (!transcribe) {
      return Promise.reject(
        new Error("No speech service is configured on the server, so there are no word times."),
      );
    }
    if (!source.hasAudio) {
      return Promise.reject(new Error(`${sourceId} has no sound to transcribe.`));
    }
    return cached(this.transcripts, sourceId, () => transcribe(source));
  }

  canReadStory(): boolean {
    return this.canTranscribe() && Boolean(this.options.readStory);
  }

  story(sourceIds: readonly string[]): Promise<StoryPlan> {
    const sources = sourceIds.map((id) => this.find(id));
    const read = this.options.readStory;
    if (!read) {
      return Promise.reject(new Error("No language model is configured on the server."));
    }
    return cached(this.stories, sourceIds.join(","), async () =>
      read(
        await Promise.all(
          sources.map(async (source) => ({
            source,
            words: labelSpeech(await this.transcript(source.id)),
          })),
        ),
      ),
    );
  }

  silences(sourceId: string): Promise<QuietSpan[]> {
    const source = this.find(sourceId);
    if (!source.hasAudio) {
      return Promise.resolve([]);
    }
    return cached(this.analysis.silences, source.path, () =>
      detectSilences(this.options.runner, {
        path: source.path,
        durationSeconds: source.durationSeconds,
        minSeconds: QUIET_SECONDS,
      }),
    );
  }

  scenes(sourceId: string): Promise<number[]> {
    const source = this.find(sourceId);
    return cached(this.analysis.scenes, source.path, () =>
      detectScenes(this.options.runner, { path: source.path }),
    );
  }

  /** The source's waveform for the rough cut's pause check (EditorWorkspace.soundLevels). */
  async soundLevels(sourceId: string): Promise<{ perSecond: number; values: Uint8Array }> {
    return { perSecond: PEAKS_PER_SECOND, values: await this.peaks(sourceId) };
  }

  /** The source's waveform: PEAKS_PER_SECOND values a second, 0 to 255. Empty without sound. */
  peaks(sourceId: string): Promise<Uint8Array> {
    const source = this.find(sourceId);
    if (!source.hasAudio) {
      return Promise.resolve(new Uint8Array(0));
    }
    return cached(this.analysis.peaks, source.path, () =>
      audioPeaks(this.options.runner, { path: source.path, perSecond: PEAKS_PER_SECOND }),
    );
  }

  /** Thumbnails along the source, for drawing it on a timeline. */
  filmstrip(sourceId: string): Promise<Filmstrip> {
    const source = this.find(sourceId);
    return cached(this.analysis.filmstrips, source.path, () =>
      filmstrip(this.options.runner, {
        path: source.path,
        durationSeconds: source.durationSeconds,
        width: source.width,
        height: source.height,
      }),
    );
  }

  frame(sourceId: string, time: number): Promise<Uint8Array> {
    return extractFrame(this.options.runner, { path: this.find(sourceId).path, time });
  }

  contactSheet(sourceId: string, start: number, end: number, count: number) {
    const source = this.find(sourceId);
    const to = Math.min(end, source.durationSeconds);
    if (!(to > start)) {
      return Promise.reject(new TimelineEditError("The end time has to be after the start time."));
    }
    return contactSheet(this.options.runner, { path: source.path, start, end: to, count });
  }

  timeline(): Timeline {
    if (!this.current) {
      throw new TimelineEditError("No video has been uploaded yet.");
    }
    return this.current;
  }

  hasTimeline(): boolean {
    return this.current !== null;
  }

  async saveTimeline(next: Timeline): Promise<void> {
    this.current = next;
    await this.options.onTimeline?.(next);
  }

  /** The last render, if the timeline and the size asked for have not changed since. */
  upToDateRender(size: RenderSize = "1080p"): RenderedCut | null {
    return this.lastRender &&
      this.lastRender.revision === this.current?.revision &&
      this.lastRenderSize === size
      ? this.lastRender
      : null;
  }

  async render(options: { readonly size?: RenderSize } = {}): Promise<RenderedCut> {
    const size = options.size ?? "1080p";
    const fresh = this.upToDateRender(size);
    if (fresh) {
      return fresh;
    }
    const timeline = this.timeline();
    await mkdir(this.options.workDir, { recursive: true });
    this.renders += 1;
    const path = join(this.options.workDir, `render-r${timeline.revision}-${this.renders}.mp4`);
    const info = await renderClips(this.options.runner, {
      sources: this.items,
      clips: videoClips(timeline),
      outputPath: path,
      size,
      ...(this.options.partCache ? { cache: this.options.partCache } : {}),
    });
    this.lastRenderSize = size;
    this.lastRender = await this.options.publish({
      path,
      info,
      revision: timeline.revision,
      sources: this.items,
    });
    return this.lastRender;
  }
}

function cached<T>(map: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let pending = map.get(key);
  if (!pending) {
    pending = make();
    pending.catch(() => map.delete(key));
    map.set(key, pending);
  }
  return pending;
}
