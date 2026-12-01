// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, stat, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { SpeechService } from "@invook/ai-models";
import {
  MediaWorkspace,
  createAnalysisCache,
  type EditorWorkspace,
  type MediaSource,
} from "@invook/editor";
import {
  createProcessFfmpegRunner,
  probeMediaFile,
  speechWavFile,
  type FfmpegRunner,
} from "@invook/renderer";
import { readTimeline, type Timeline } from "@invook/schema";

type Transcript = Awaited<ReturnType<SpeechService["transcribe"]>>;

/** One local project as stored in `<home>/projects/<id>/project.json`. */
type StoredProject = {
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly sources: readonly {
    readonly id: string;
    readonly path: string;
    readonly filename: string;
    /** Set once the source has joined the timeline, so a source the agent took out stays out. */
    readonly placed?: boolean;
  }[];
  readonly timeline: Timeline | null;
};

export type LocalProjectSummary = {
  readonly projectId: string;
  readonly name: string;
  readonly sources: number;
  readonly folder: string;
};

/**
 * Projects on this machine, for `invook mcp --local` and `invook edit --local`.
 * Videos stay where they are on disk and are never uploaded. ffmpeg runs
 * here. Word times come from a speech service only when its key is set.
 */
export class LocalProjects {
  private readonly runner: FfmpegRunner;
  private readonly analysis = createAnalysisCache();
  private ffmpegChecked: Promise<void> | null = null;

  constructor(
    private readonly home: string,
    private readonly speech: SpeechService | null,
    runner?: FfmpegRunner,
  ) {
    this.runner = runner ?? createProcessFfmpegRunner();
  }

  get root(): string {
    return join(this.home, "projects");
  }

  async create(name: string): Promise<LocalProjectSummary> {
    const trimmed = name.trim() || "Untitled";
    const slug =
      trimmed
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 40) || "project";
    const id = `${slug}-${randomBytes(3).toString("hex")}`;
    const project: StoredProject = {
      id,
      name: trimmed,
      createdAt: new Date().toISOString(),
      sources: [],
      timeline: null,
    };
    await this.write(project);
    return this.summary(project);
  }

  async list(): Promise<LocalProjectSummary[]> {
    const names = await readdir(this.root).catch(() => [] as string[]);
    const projects: LocalProjectSummary[] = [];
    for (const name of names.sort()) {
      const project = await this.read(name).catch(() => null);
      if (project) {
        projects.push(this.summary(project));
      }
    }
    return projects;
  }

  /** Add a video file from this machine as the project's next source. */
  async addVideo(projectId: string, path: string): Promise<string> {
    await this.checkFfmpeg();
    const project = await this.read(projectId);
    const absolute = resolve(path);
    const found = await stat(absolute).catch(() => null);
    if (!found?.isFile()) {
      throw new Error(`There is no file at ${absolute}.`);
    }
    const known = project.sources.find((item) => item.path === absolute);
    if (known) {
      return `${basename(absolute)} is already ${known.id} in ${projectId}.`;
    }
    const info = await probeMediaFile(this.runner, absolute);
    const highest = project.sources.reduce(
      (top, item) => Math.max(top, Number(/^s(\d+)$/.exec(item.id)?.[1] ?? 0)),
      0,
    );
    const id = `s${highest + 1}`;
    const updated: StoredProject = {
      ...project,
      sources: [...project.sources, { id, path: absolute, filename: basename(absolute) }],
    };
    await this.write(updated);
    // Opening the workspace puts the new source at the end of the timeline.
    await this.open(projectId);
    return `Added ${basename(absolute)} to ${projectId} as ${id} (${info.durationSeconds.toFixed(2)}s, ${info.width ?? "?"}x${info.height ?? "?"}, ${info.hasAudio ? "with sound" : "no sound"}).`;
  }

  async open(projectId: string): Promise<EditorWorkspace> {
    await this.checkFfmpeg();
    let project = await this.read(projectId);
    const folder = this.folder(projectId);
    const speech = this.speech;
    const workspace = new MediaWorkspace({
      runner: this.runner,
      workDir: join(folder, ".renders"),
      timeline: project.timeline,
      analysisCache: this.analysis,
      noSourcesHint: `Add one with add_video and the path of a video file on this computer (projectId ${projectId}).`,
      transcribe: speech ? (source) => this.transcript(folder, speech, source) : null,
      onTimeline: async (timeline) => {
        project = { ...project, timeline };
        await this.write(project);
      },
      publish: async (render) => {
        const path = join(folder, "renders", `cut-r${render.revision}.mp4`);
        await mkdir(join(folder, "renders"), { recursive: true });
        await rename(render.path, path);
        return {
          url: path,
          filename: basename(path),
          durationSeconds: render.info.durationSeconds,
          revision: render.revision,
        };
      },
    });
    for (const item of project.sources) {
      // A source added since the timeline was saved joins the end of the cut.
      await workspace.addSource({
        path: item.path,
        filename: item.filename,
        id: item.id,
        append: item.placed !== true,
      });
    }
    if (project.sources.some((item) => item.placed !== true)) {
      project = { ...project, sources: project.sources.map((item) => ({ ...item, placed: true })) };
      await this.write(project);
    }
    return workspace;
  }

  private async transcript(
    folder: string,
    speech: SpeechService,
    source: MediaSource,
  ): Promise<Transcript> {
    const file = await stat(source.path);
    const cached = join(
      folder,
      "transcripts",
      `${source.id}-${file.size}-${Math.round(file.mtimeMs)}.${speech.name}.json`,
    );
    const hit = await readFile(cached, "utf8").catch(() => null);
    if (hit) {
      return JSON.parse(hit) as Transcript;
    }
    const transcript = await speech.transcribe(await speechWavFile(this.runner, source.path));
    await mkdir(join(folder, "transcripts"), { recursive: true });
    await writeFile(cached, JSON.stringify(transcript));
    return transcript;
  }

  private checkFfmpeg(): Promise<void> {
    if (!this.ffmpegChecked) {
      this.ffmpegChecked = this.runner.exec(["-hide_banner", "-version"]).then(
        (result) => {
          if (result.code !== 0) {
            throw new Error(ffmpegMissing);
          }
        },
        () => {
          throw new Error(ffmpegMissing);
        },
      );
      this.ffmpegChecked.catch(() => {
        this.ffmpegChecked = null;
      });
    }
    return this.ffmpegChecked;
  }

  private folder(projectId: string): string {
    if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(projectId)) {
      throw new Error(`There is no local project called ${projectId}.`);
    }
    return join(this.root, projectId);
  }

  private async read(projectId: string): Promise<StoredProject> {
    const text = await readFile(join(this.folder(projectId), "project.json"), "utf8").catch(
      () => null,
    );
    if (!text) {
      throw new Error(
        `There is no local project called ${projectId}. Make one with create_project.`,
      );
    }
    const parsed = JSON.parse(text) as StoredProject;
    return { ...parsed, timeline: parsed.timeline ? readTimeline(parsed.timeline) : null };
  }

  private async write(project: StoredProject): Promise<void> {
    const folder = this.folder(project.id);
    await mkdir(folder, { recursive: true });
    const path = join(folder, "project.json");
    const partial = `${path}.${process.pid}.part`;
    await writeFile(partial, `${JSON.stringify(project, null, 2)}\n`);
    await rename(partial, path);
  }

  private summary(project: StoredProject): LocalProjectSummary {
    return {
      projectId: project.id,
      name: project.name,
      sources: project.sources.length,
      folder: this.folder(project.id),
    };
  }
}

const ffmpegMissing =
  "ffmpeg is not installed on this computer. Install it (macOS: brew install ffmpeg; Windows: winget install ffmpeg; Linux: your package manager) or set INVOOK_FFMPEG to its path.";
