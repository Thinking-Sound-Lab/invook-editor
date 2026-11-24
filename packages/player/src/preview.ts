// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { planAudio, type PlannedSource } from "@invook/audio-plan";
import { assetIdentity, reconcileByClipId, type GraphUpdate, type Runtime } from "@invook/runtime";
import type { MediaHandle } from "@invook/runtime";
import { framesPerSecond, secondsToFrame, type RenderGraph } from "@invook/timeline";

const nativeNow = performance.now.bind(performance);
const nativeTimeout = setTimeout.bind(globalThis);
const nativeDelay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    nativeTimeout(resolve, ms);
  });

export type PreviewMeasurement = {
  frame: number;
  masterSeconds: number;
  drifts: { id: string; seconds: number }[];
};

export type PreviewController = {
  play(): Promise<void>;
  pause(): void;
  seek(frame: number): Promise<void>;
  /**
   * Apply a resolved graph without restarting playback. Unchanged clip ids
   * keep their DOM node and media clock.
   */
  replaceGraph(
    graph: RenderGraph,
    update?: GraphUpdate,
  ): Promise<ReturnType<typeof reconcileByClipId>>;
  setVolume(volume: number): void;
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
  let graph = options.graph;
  let plan = planAudio(graph);
  const buffers = new Map<string, AudioBuffer>();
  await loadMissing(plan.sources);
  const master = options.context.createGain();
  master.gain.value = 1;
  master.connect(options.context.destination);
  let origin = 0;
  let playing = false;
  let audioClock = false;
  let handle = 0;
  const nodes: AudioNode[] = [];

  async function loadMissing(sources: readonly PlannedSource[]): Promise<void> {
    for (const source of sources) {
      const key = bufferKey(source);
      if (buffers.has(key)) continue;
      if (source.volume <= 0 && source.fadeInSeconds <= 0) continue;
      buffers.set(key, await options.loadBuffer(source.url));
    }
  }

  function secondsPerFrame(): number {
    return 1 / framesPerSecond(graph.fps);
  }

  function clockSeconds(): number {
    return audioClock ? options.context.currentTime : nativeNow() / 1000;
  }

  function masterSeconds(): number {
    if (!playing) return options.runtime.frame / framesPerSecond(graph.fps);
    return Math.max(0, clockSeconds() - origin);
  }

  function frameNow(): number {
    const fps = framesPerSecond(graph.fps);
    const frame = Math.floor(masterSeconds() * fps + 1e-8);
    return Math.max(0, Math.min(Math.max(graph.duration - 1, 0), frame));
  }

  async function tick(): Promise<void> {
    if (!playing) return;
    const frame = frameNow();
    await options.runtime.seek(frame, { holdMedia: true });
    correct(options.runtime.media(), frame, secondsPerFrame());
    handle = options.scheduleFrame(() => {
      void tick();
    });
  }

  return {
    async play() {
      if (playing) return;
      if (options.context.state === "suspended") {
        await Promise.race([
          options.context.resume().then(
            () => undefined,
            () => undefined,
          ),
          nativeDelay(40),
        ]);
      }
      audioClock = options.context.state === "running";
      origin = clockSeconds() - options.runtime.frame / framesPerSecond(graph.fps);
      if (audioClock) {
        for (const source of plan.sources) {
          const buffer = buffers.get(bufferKey(source));
          if (!buffer) continue;
          nodes.push(scheduleSource(options.context, master, source, buffer, origin));
        }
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
      stopNodes(nodes);
      nodes.length = 0;
      for (const media of options.runtime.media()) media.element?.pause();
    },
    async seek(frame: number) {
      const next = Math.max(0, Math.min(Math.max(graph.duration - 1, 0), frame));
      await options.runtime.seek(next);
      if (playing) origin = clockSeconds() - next / framesPerSecond(graph.fps);
    },
    async replaceGraph(next: RenderGraph, update?: GraphUpdate) {
      const decision = reconcileByClipId(graph, next);
      const nextPlan = planAudio(next);
      const audioSame = audioSignature(plan.sources) === audioSignature(nextPlan.sources);
      graph = next;
      plan = nextPlan;
      await loadMissing(plan.sources);
      await options.runtime.updateGraph(next, {
        ...(update?.scenes ? { scenes: update.scenes } : {}),
        holdMedia: playing,
      });
      if (!audioSame && playing && audioClock) {
        stopNodes(nodes);
        nodes.length = 0;
        for (const source of plan.sources) {
          const buffer = buffers.get(bufferKey(source));
          if (!buffer) continue;
          nodes.push(scheduleSource(options.context, master, source, buffer, origin));
        }
      }
      return decision;
    },
    setVolume(volume: number) {
      master.gain.value = Math.min(1, Math.max(0, volume));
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

function bufferKey(source: PlannedSource): string {
  return `${source.id}\0${assetIdentity(source.url)}`;
}

/** Playback identity. A new signature on the same object does not count as a change. */
function audioSignature(sources: readonly PlannedSource[]): string {
  return JSON.stringify(
    sources.map((source) => ({
      id: source.id,
      url: assetIdentity(source.url),
      startSeconds: source.startSeconds,
      durationSeconds: source.durationSeconds,
      sourceOffsetSeconds: source.sourceOffsetSeconds,
      speed: source.speed,
      volume: source.volume,
      fadeInSeconds: source.fadeInSeconds,
      fadeOutSeconds: source.fadeOutSeconds,
      envelope: source.envelope,
    })),
  );
}

function stopNodes(nodes: AudioNode[]): void {
  const Source = globalThis.AudioBufferSourceNode;
  for (const node of nodes) {
    if (typeof Source === "function" && !(node instanceof Source)) continue;
    if (!("stop" in node) || typeof node.stop !== "function") continue;
    try {
      node.stop();
    } catch {
      // Already stopped.
    }
  }
}

function scheduleSource(
  context: AudioContext,
  master: GainNode,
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
  gain.connect(master);
  const when = origin + source.startSeconds;
  const offset = source.sourceOffsetSeconds;
  const duration = source.durationSeconds / source.speed;
  player.start(Math.max(context.currentTime, when), offset, duration);
  return player;
}

export function frameOf(seconds: number, graph: RenderGraph): number {
  return secondsToFrame(seconds, graph.fps);
}
