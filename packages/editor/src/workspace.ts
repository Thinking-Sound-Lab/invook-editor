// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { StoryPlan, Transcript } from "@invook/core";
import type { RenderSize } from "@invook/renderer";
import type { Timeline } from "@invook/schema";

export type SourceVideo = {
  /** Short id the agent uses, such as `s1`. */
  readonly id: string;
  readonly filename: string;
  readonly durationSeconds: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean;
};

export type QuietSpan = { readonly start: number; readonly end: number };

/** A rendered cut the user can play and download. */
export type RenderedCut = {
  /** Where the video is: a link to watch it, an API media path, or a file path on this machine. */
  readonly url: string;
  readonly filename: string;
  readonly durationSeconds: number;
  readonly revision: number;
  readonly assetId?: string;
};

/**
 * What the agent's tools need from the place they run: the uploaded videos,
 * what can be learnt from their sound and picture, the timeline, and a way to
 * render it. `MediaWorkspace` implements this over files and ffmpeg.
 */
export interface EditorWorkspace {
  sources(): readonly SourceVideo[];
  /** What to tell the agent when the project has no video yet: how to add one here. */
  noSourcesHint(): string;
  /** Whether word times can be made. Without them the agent works from silence detection. */
  canTranscribe(): boolean;
  /** Word times for one source. Throws when no speech service is configured. */
  transcript(sourceId: string): Promise<Transcript>;
  /** Whether a language model can read the transcripts as an editor would. */
  canReadStory(): boolean;
  /**
   * What a language model makes of these sources' transcripts, read together:
   * what the video says, the words the speaker would not keep (retakes across
   * every take, false starts, stumbles), and the order the pieces should play
   * in. Cuts and starts are `labelSpeech(transcript)` indexes.
   */
  story(sourceIds: readonly string[]): Promise<StoryPlan>;
  /** Spans where the sound drops below speech level, from the audio alone. */
  silences(sourceId: string): Promise<readonly QuietSpan[]>;
  /**
   * The loudest sample of each slice of the source's sound, 0 to 255,
   * `perSecond` slices a second. The rough cut measures pauses with it; a
   * workspace without it cuts from word times alone.
   */
  soundLevels?(
    sourceId: string,
  ): Promise<{ readonly perSecond: number; readonly values: Uint8Array }>;
  /** Source times where the picture cuts to a new shot. */
  scenes(sourceId: string): Promise<readonly number[]>;
  /** One JPEG frame at a source time. */
  frame(sourceId: string, time: number): Promise<Uint8Array>;
  /** Evenly spaced frames from a source span, tiled into one JPEG, with each tile's time. */
  contactSheet(
    sourceId: string,
    start: number,
    end: number,
    count: number,
  ): Promise<{ readonly jpeg: Uint8Array; readonly times: readonly number[] }>;
  timeline(): Timeline;
  saveTimeline(next: Timeline): Promise<void>;
  /** Render the current timeline for the user to watch, 1080p unless asked otherwise. */
  render(options?: { readonly size?: RenderSize }): Promise<RenderedCut>;
}
