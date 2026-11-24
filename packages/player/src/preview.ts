// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { planAudio, type PlannedSource } from "@invook/audio-plan";
import type { MediaHandle, Runtime } from "@invook/runtime";
import { framesPerSecond, secondsToFrame, type RenderGraph } from "@invook/timeline";

export type PreviewMeasurement = {
  frame: number;
  masterSeconds: number;
  drifts: { id: string; seconds: number }[];
};

export type PreviewController = {
  play(): Promise<void>;
  pause(): void;
  seek(frame: number): Promise<void>;
  measure(): PreviewMeasurement;
  dispose(): void;
  readonly playing: boolean;
};

/**
 * How far a media element's clock sits from the master clock.
 * A positive value means the picture is ahead of the audio clock.
 */
export function driftSeconds(mediaTime: number, masterTime: number): number {
  return mediaTime - masterTime;
}

/**
 * The time to assign when the picture has wandered by more than one frame.
 * `null` means the element should keep running freely.
 */
export function correctedMediaTime(
  mediaTime: number,
  masterTime: number,
  secondsPerFrame: number,
): number | null {
  if (Math.abs(driftSeconds(mediaTime, masterTime)) > secondsPerFrame) return masterTime;
  return null;
}

export async function createPreview(options: {
  runtime: Runtime;
  graph: RenderGraph;
  context: AudioContext;
  scheduleFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (handle: number) => void;
  loadBuffer: (url: string) => Promise<AudioBuffer>;
}): Promise<PreviewController> {
  const plan = planAudio(options.graph);
  const buffers = new Map<string, AudioBuffer>();
  for (const source of plan.sources) {
    if (source.volume <= 0 && source.fadeInSeconds <= 0) continue;
    buffers.set(source.id, await options.loadBuffer(source.url));
  }
  const fps = framesPerSecond(options.graph.fps);
  const secondsPerFrame = 1 / fps;
  let origin = 0;
  let playing = false;
  let handle = 0;
  const nodes: AudioNode[] = [];

  function masterSeconds(): number {
    if (!playing) return options.runtime.frame / fps;
    return Math.max(0, options.context.currentTime - origin);
  }

  function frameNow(): number {
    const frame = Math.floor(masterSeconds() * fps + 1e-8);
    return Math.max(0, Math.min(options.graph.duration - 1, frame));
  }

  async function tick(): Promise<void> {
    if (!playing) return;
    const frame = frameNow();
    await options.runtime.seek(frame, { holdMedia: true });
    correct(options.runtime.media(), frame, secondsPerFrame);
    handle = options.scheduleFrame(() => {
      void tick();
    });
  }

  return {
    async play() {
      if (playing) return;
      if (options.context.state === "suspended") await options.context.resume();
      origin = options.context.currentTime - options.runtime.frame / fps;
      for (const source of plan.sources) {
        const buffer = buffers.get(source.id);
        if (!buffer) continue;
        nodes.push(scheduleSource(options.context, source, buffer, origin));
      }
      playing = true;
      await options.runtime.seek(frameNow(), { holdMedia: true });
      for (const media of options.runtime.media()) {
        if (media.element?.paused) await media.element.play().catch(() => undefined);
      }
      handle = options.scheduleFrame(() => {
        void tick();
      });
    },
    pause() {
      playing = false;
      options.cancelFrame(handle);
      for (const node of nodes) {
        if (node instanceof AudioBufferSourceNode) {
          try {
            node.stop();
          } catch {
            // Already stopped.
          }
        }
      }
      nodes.length = 0;
      for (const media of options.runtime.media()) media.element?.pause();
    },
    async seek(frame: number) {
      const next = Math.max(0, Math.min(options.graph.duration - 1, frame));
      await options.runtime.seek(next);
      if (playing) origin = options.context.currentTime - next / fps;
    },
    measure() {
      const frame = playing ? frameNow() : options.runtime.frame;
      return {
        frame,
        masterSeconds: masterSeconds(),
        drifts: options.runtime.media().map((media) => ({
          id: media.id,
          seconds: driftSeconds(
            media.element?.currentTime ?? media.expectedTime(frame),
            media.expectedTime(frame),
          ),
        })),
      };
    },
    dispose() {
      playing = false;
      options.cancelFrame(handle);
      options.runtime.dispose();
    },
    get playing() {
      return playing;
    },
  };
}

export function correct(
  media: readonly MediaHandle[],
  frame: number,
  secondsPerFrame: number,
): void {
  for (const clip of media) {
    const element = clip.element;
    if (!element) continue;
    const expected = clip.expectedTime(frame);
    const next = correctedMediaTime(element.currentTime, expected, secondsPerFrame);
    if (next !== null) element.currentTime = next;
  }
}

function scheduleSource(
  context: AudioContext,
  source: PlannedSource,
  buffer: AudioBuffer,
  origin: number,
): AudioBufferSourceNode {
  const player = context.createBufferSource();
  player.buffer = buffer;
  player.playbackRate.value = source.speed;
  const gain = context.createGain();
  const first = source.envelope[0];
  gain.gain.setValueAtTime(first?.gain ?? source.volume, origin);
  for (const point of source.envelope) {
    gain.gain.linearRampToValueAtTime(point.gain, origin + point.seconds);
  }
  player.connect(gain);
  gain.connect(context.destination);
  const when = origin + source.startSeconds;
  const offset = source.sourceOffsetSeconds;
  const duration = source.durationSeconds / source.speed;
  player.start(Math.max(context.currentTime, when), offset, duration);
  return player;
}

export function frameOf(seconds: number, graph: RenderGraph): number {
  return secondsToFrame(seconds, graph.fps);
}
