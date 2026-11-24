// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  frameToSeconds,
  framesPerSecond,
  type AudioSource,
  type FrameRate,
  type RenderGraph,
} from "@invook/timeline";

export const MIX_SAMPLE_RATE = 48_000;
export const MIX_CHANNELS = 2;

export type GainPoint = {
  seconds: number;
  gain: number;
};

export type PlannedSource = {
  id: string;
  url: string;
  startSeconds: number;
  durationSeconds: number;
  sourceOffsetSeconds: number;
  speed: number;
  volume: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  envelope: GainPoint[];
};

export type AudioPlan = {
  sampleRate: number;
  channels: number;
  sources: PlannedSource[];
};

/** Sources the mix actually reads. Muted and silent clips are left out. */
export function audibleSources(plan: AudioPlan): PlannedSource[] {
  return plan.sources.filter((source) => source.volume > 0 || source.fadeInSeconds > 0);
}

export function planAudio(graph: Pick<RenderGraph, "fps" | "audio">): AudioPlan {
  return {
    sampleRate: MIX_SAMPLE_RATE,
    channels: MIX_CHANNELS,
    sources: graph.audio
      .filter((source) => !source.muted)
      .map((source) => planSource(source, graph.fps)),
  };
}

export function planSource(source: AudioSource, fps: FrameRate): PlannedSource {
  const startSeconds = frameToSeconds(source.start, fps);
  const durationSeconds = frameToSeconds(source.duration, fps);
  const fadeInSeconds = frameToSeconds(source.fadeIn, fps);
  const fadeOutSeconds = frameToSeconds(source.fadeOut, fps);
  const sourceOffsetSeconds = frameToSeconds(source.sourceIn, fps);
  const envelope = gainEnvelope({
    startSeconds,
    durationSeconds,
    fadeInSeconds,
    fadeOutSeconds,
    volume: source.volume,
  });
  return {
    id: source.id,
    url: source.url,
    startSeconds,
    durationSeconds,
    sourceOffsetSeconds,
    speed: source.speed,
    volume: source.volume,
    fadeInSeconds,
    fadeOutSeconds,
    envelope,
  };
}

export function gainEnvelope(input: {
  startSeconds: number;
  durationSeconds: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  volume: number;
}): GainPoint[] {
  const end = input.startSeconds + input.durationSeconds;
  const fadeIn = Math.min(input.fadeInSeconds, input.durationSeconds);
  const fadeOut = Math.min(input.fadeOutSeconds, Math.max(0, input.durationSeconds - fadeIn));
  const points: GainPoint[] = [
    { seconds: input.startSeconds, gain: fadeIn > 0 ? 0 : input.volume },
  ];
  if (fadeIn > 0) points.push({ seconds: input.startSeconds + fadeIn, gain: input.volume });
  if (fadeOut > 0) {
    const fadeStart = end - fadeOut;
    const previous = points[points.length - 1];
    if (!previous || previous.seconds < fadeStart) {
      points.push({ seconds: fadeStart, gain: input.volume });
    }
    points.push({ seconds: end, gain: 0 });
  } else {
    points.push({ seconds: end, gain: input.volume });
  }
  return points;
}

/** Gain at a composition time, from the envelope. Used by the preview and the tests. */
export function gainAt(envelope: readonly GainPoint[], seconds: number): number {
  const first = envelope[0];
  if (!first || seconds <= first.seconds) return first?.gain ?? 0;
  for (let index = 1; index < envelope.length; index += 1) {
    const right = envelope[index];
    const left = envelope[index - 1];
    if (!right || !left) continue;
    if (seconds <= right.seconds) {
      const span = right.seconds - left.seconds;
      if (span <= 0) return right.gain;
      const mix = (seconds - left.seconds) / span;
      return left.gain + (right.gain - left.gain) * mix;
    }
  }
  return envelope[envelope.length - 1]?.gain ?? 0;
}

/**
 * ffmpeg audio graph for one mix of the whole timeline.
 * `atrim`, `atempo`, `afade`, `volume`, `adelay` and `amix` without normalisation.
 * On the pinned ffmpeg 8.1.3 build, a bare adelay number is milliseconds
 * (`S` is samples, `s` is seconds). One millisecond is inside a frame at 24 fps.
 */
export function ffmpegAudioGraph(plan: AudioPlan): { filter: string; output: string } | null {
  const sources = audibleSources(plan);
  if (sources.length === 0) return null;
  if (sources.length === 1) {
    const only = sources[0];
    if (!only) return null;
    return {
      filter: `${sourceChain(only, 0, false)},aformat=sample_rates=${MIX_SAMPLE_RATE}:channel_layouts=stereo[aout]`,
      output: "[aout]",
    };
  }
  const chains = sources.map((source, index) => sourceChain(source, index, true));
  const labels = sources.map((_, index) => `[a${index}]`).join("");
  return {
    filter: `${chains.join(";")};${labels}amix=inputs=${sources.length}:duration=longest:dropout_transition=0:normalize=0,aformat=sample_rates=${MIX_SAMPLE_RATE}:channel_layouts=stereo[aout]`,
    output: "[aout]",
  };
}

function sourceChain(source: PlannedSource, index: number, labeled: boolean): string {
  const played = source.durationSeconds;
  const end = source.sourceOffsetSeconds + source.durationSeconds * source.speed;
  const steps = [
    `atrim=start=${formatSeconds(source.sourceOffsetSeconds)}:end=${formatSeconds(end)}`,
    "asetpts=PTS-STARTPTS",
    ...atempoFilters(source.speed),
    `aresample=${MIX_SAMPLE_RATE}`,
    "aformat=channel_layouts=stereo",
  ];
  if (source.fadeInSeconds > 0) {
    steps.push(`afade=t=in:st=0:d=${formatSeconds(source.fadeInSeconds)}`);
  }
  if (source.fadeOutSeconds > 0) {
    const start = Math.max(0, played - source.fadeOutSeconds);
    steps.push(`afade=t=out:st=${formatSeconds(start)}:d=${formatSeconds(source.fadeOutSeconds)}`);
  }
  steps.push(`volume=${formatSeconds(source.volume)}`);
  const delay = Math.round(source.startSeconds * 1000);
  steps.push(`adelay=${delay}|${delay}:all=1`);
  const body = `[${index}:a]${steps.join(",")}`;
  return labeled ? `${body}[a${index}]` : body;
}

function atempoFilters(speed: number): string[] {
  if (speed === 1) return [];
  const factors: number[] = [];
  let remaining = speed;
  while (remaining > 2) {
    factors.push(2);
    remaining /= 2;
  }
  while (remaining < 0.5) {
    factors.push(0.5);
    remaining /= 0.5;
  }
  factors.push(remaining);
  return factors.map((factor) => `atempo=${formatSeconds(factor)}`);
}

function formatSeconds(value: number): string {
  return String(Math.round(value * 1_000_000) / 1_000_000);
}

export function projectFrameSeconds(fps: FrameRate): number {
  return 1 / framesPerSecond(fps);
}
