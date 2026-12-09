// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * What an export draws, shared by the browser exporter. It follows the
 * server's render plan (packages/renderer): the first clip's source sets the
 * frame rate and shape, and every clip edge moves to the nearest output frame
 * so each clip's sound is exactly as long as its picture.
 */

/** `1080p` and `720p` cap the short side of the picture; `source` keeps the first clip's size. */
export type ExportSize = "720p" | "1080p" | "source";

export type ExportClip = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
  /** Playback speed; 1 when left out. */
  readonly speed?: number;
};

export type ExportPiece = {
  readonly sourceId: string;
  /** Source seconds. The start is on the output's frame grid; at speed 1, so is the end. */
  readonly in: number;
  readonly out: number;
  /** Output frames: the span's length over its speed. */
  readonly frames: number;
  /** Where the piece starts in the export, in seconds. */
  readonly outputStart: number;
  readonly speed: number;
};

/**
 * The sound of two pieces overlaps at every join; the picture still cuts on
 * the frame, so the length and sync do not change. The kept speech on both
 * sides plays at full volume: the piece before plays on past its out point,
 * fading out, and the piece after starts before its in point, fading in. Each
 * side runs over the quiet sound beside the cut (`joinSides`), from
 * JOIN_CROSSFADE_SECONDS / 2 up to MAX_JOIN_SIDE_SECONDS, so the room's sound
 * carries over the cut instead of jumping and no cut word creeps back in. The
 * preview does the same; the server's render keeps a 50 ms crossfade.
 */
export const JOIN_CROSSFADE_SECONDS = 0.05;
/** The furthest a join's sound runs past either side of a cut, over quiet sound. */
export const MAX_JOIN_SIDE_SECONDS = 0.1;
/** Below this share of a recording's speech level (its 90th percentile), sound is quiet: about -20 dB. */
const QUIET_SHARE = 0.1;

/** A source's sound level: the loudest sample of each slice, 0 to 255, `perSecond` slices a second. */
export type Levels = { readonly perSecond: number; readonly values: Uint8Array };

/** How far a piece's sound runs past its start and its end at the joins, in seconds of the export. */
export type JoinSides = { readonly before: number; readonly after: number };

/**
 * Each piece's sound beyond its edges at the joins: as far as the sound stays
 * quiet beside the cut, between the minimum and the maximum side, and never
 * longer than the neighbouring piece. The first piece has nothing before it
 * and the last nothing after. Without levels for a source, its sides are the
 * minimum.
 */
export function joinSides(
  pieces: readonly {
    readonly sourceId: string;
    readonly in: number;
    readonly out: number;
    readonly speed?: number;
  }[],
  levels: (sourceId: string) => Levels | null,
): JoinSides[] {
  const least = JOIN_CROSSFADE_SECONDS / 2;
  const length = (index: number) => {
    const piece = pieces[index];
    return piece ? (piece.out - piece.in) / (piece.speed ?? 1) : 0;
  };
  return pieces.map((piece, index) => {
    const speed = piece.speed ?? 1;
    const source = levels(piece.sourceId);
    const side = (direction: -1 | 1, edge: number, neighbour: number) => {
      const quiet = source ? quietRun(source, edge, direction, MAX_JOIN_SIDE_SECONDS * speed) : 0;
      return Math.min(Math.max(least, quiet / speed), MAX_JOIN_SIDE_SECONDS, length(neighbour));
    };
    return {
      before: index === 0 ? 0 : side(-1, piece.in, index - 1),
      after: index === pieces.length - 1 ? 0 : side(1, piece.out, index + 1),
    };
  });
}

const speechLevels = new WeakMap<Levels, number>();

/** How long the sound stays quiet from a source time, forwards or backwards, up to `limit` seconds. */
function quietRun(levels: Levels, time: number, direction: -1 | 1, limit: number): number {
  let speech = speechLevels.get(levels);
  if (speech === undefined) {
    const sorted = [...levels.values].sort((left, right) => left - right);
    speech = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
    speechLevels.set(levels, speech);
  }
  if (speech < 8) {
    return 0;
  }
  const threshold = Math.max(2, speech * QUIET_SHARE);
  const slice = 1 / levels.perSecond;
  let run = 0;
  let index = Math.floor(time * levels.perSecond) + (direction === 1 ? 0 : -1);
  while (run < limit && index >= 0 && index < levels.values.length) {
    if (levels.values[index]! >= threshold) {
      break;
    }
    run += slice;
    index += direction;
  }
  return Math.min(run, limit);
}

/** The very start and end of the video fade this fast, so they do not click (as on the server). */
export const EDGE_FADE_SECONDS = 0.012;

/**
 * Gains for a crossfade at `position` (0 at its start, 1 at its end), on
 * quarter-sine curves: their powers add up to one, so a join keeps its loudness.
 */
export function crossfadeGains(position: number): { readonly out: number; readonly in: number } {
  const at = Math.min(1, Math.max(0, position));
  return { out: Math.cos((at * Math.PI) / 2), in: Math.sin((at * Math.PI) / 2) };
}

export function exportFps(fps: number | null): number {
  return Math.round(fps ?? 30) || 30;
}

/** The export's picture size: the source's shape, its short side capped by `size`, even numbers. */
export function exportDimensions(
  width: number,
  height: number,
  size: ExportSize,
): { readonly width: number; readonly height: number } {
  const limit = size === "720p" ? 720 : size === "1080p" ? 1080 : Number.POSITIVE_INFINITY;
  const scale = Math.min(1, limit / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale) };
}

/** The clips on the frame grid, each with its frame count and place in the export. Clips under a frame drop out. */
export function planExport(clips: readonly ExportClip[], fps: number): ExportPiece[] {
  const pieces: ExportPiece[] = [];
  let frameCursor = 0;
  for (const clip of clips) {
    const speed = clip.speed ?? 1;
    const start = Math.round(clip.in * fps) / fps;
    // As on the server: whole output frames, so another speed moves the end instead.
    const frames = Math.round(((Math.round(clip.out * fps) / fps - start) * fps) / speed);
    if (frames < 1) {
      continue;
    }
    pieces.push({
      sourceId: clip.sourceId,
      in: start,
      out: Math.round((start + (frames / fps) * speed) * 1e6) / 1e6,
      frames,
      outputStart: frameCursor / fps,
      speed,
    });
    frameCursor += frames;
  }
  return pieces;
}

/**
 * Where a display position (u right, v down, both 0 to 1) reads the stored
 * frame, for a frame that must be turned `rotation` degrees clockwise and then
 * mirrored when `flip` is set. Texture t runs down from the frame's first row.
 */
export function textureCoordinate(
  u: number,
  v: number,
  rotation: 0 | 90 | 180 | 270,
  flip: boolean,
): readonly [number, number] {
  const x = flip ? 1 - u : u;
  switch (rotation) {
    case 90:
      return [v, 1 - x];
    case 180:
      return [1 - x, 1 - v];
    case 270:
      return [1 - v, x];
    default:
      return [x, v];
  }
}

function even(value: number): number {
  return Math.max(2, Math.round(value / 2) * 2);
}

/**
 * Fade a piece's planar sound in and out, in place: over its `before` and
 * `after` samples of extra sound at a join, leaving its own sound whole, or
 * over `edge` samples at the very start and end of the video.
 */
export function shapeEnds(
  planar: Float32Array,
  channels: number,
  before: number,
  after: number,
  edge: number,
): void {
  const total = planar.length / channels;
  const quick = Math.min(edge, Math.floor(total / 4));
  const fadeIn = before > 0 ? Math.min(total, before) : quick;
  const fadeOut = after > 0 ? Math.min(total, after) : quick;
  for (let channel = 0; channel < channels; channel += 1) {
    const plane = planar.subarray(channel * total, (channel + 1) * total);
    for (let index = 0; index < fadeIn; index += 1) {
      plane[index]! *= before > 0 ? crossfadeGains(index / fadeIn).in : index / fadeIn;
    }
    for (let index = 0; index < fadeOut; index += 1) {
      const at = total - fadeOut + index;
      plane[at]! *=
        after > 0 ? crossfadeGains(index / fadeOut).out : (fadeOut - 1 - index) / fadeOut;
    }
  }
}

/**
 * Overlap-adds each piece's planar sound, with its extra sound either side,
 * and hands out finished sound in order: everything before the point where
 * the next piece's extra sound starts.
 */
export class SoundMixer {
  /** Mixed sound not handed out yet, a plane per channel, from sample `start` of the export. */
  private pending: Float32Array[];
  private start = 0;
  /** Where the next piece's own sound starts, in samples. */
  private cursor = 0;

  constructor(private readonly channels: number) {
    this.pending = Array.from({ length: channels }, () => new Float32Array(0));
  }

  /**
   * Add a piece: `before` extra samples, `length` of its own, then `after`
   * extra samples, as planar sound. `hold` is how far back from the end of its
   * own sound the next piece's extra sound reaches, so that much stays pending.
   * Returns the sound now finished, as planar data and the export sample it
   * starts at, or null when there is none yet.
   */
  add(
    planar: Float32Array,
    before: number,
    length: number,
    after: number,
    hold: number = after,
  ): { readonly data: Float32Array; readonly start: number } | null {
    const total = before + length + after;
    const at = this.cursor - before;
    for (let channel = 0; channel < this.channels; channel += 1) {
      const plane = planar.subarray(channel * total, (channel + 1) * total);
      let held = this.pending[channel]!;
      if (at + total - this.start > held.length) {
        const grown = new Float32Array(at + total - this.start);
        grown.set(held);
        held = grown;
        this.pending[channel] = held;
      }
      for (let index = 0; index < total; index += 1) {
        const target = at + index - this.start;
        if (target >= 0) {
          held[target]! += plane[index]!;
        }
      }
    }
    this.cursor += length;
    return this.take(this.cursor - hold);
  }

  private take(until: number): { readonly data: Float32Array; readonly start: number } | null {
    const count = until - this.start;
    if (count <= 0) {
      return null;
    }
    const data = new Float32Array(count * this.channels);
    for (let channel = 0; channel < this.channels; channel += 1) {
      const held = this.pending[channel]!;
      data.set(held.subarray(0, count), channel * count);
      this.pending[channel] = held.slice(count);
    }
    const start = this.start;
    this.start = until;
    return { data, start };
  }
}

/** Each grain of sound stretchSound moves, in seconds; half of it overlaps the next. */
const GRAIN_SECONDS = 0.03;
/** How far stretchSound looks around a grain's place for where it continues the last one best. */
const SEARCH_SECONDS = 0.01;
/** stretchSound compares grains on every few samples, which is plenty to line up a voice. */
const SEARCH_STEP = 4;

/**
 * Stretch planar sound to `frames` samples a channel without changing its
 * pitch, so a sped-up voice does not sound higher (WSOLA). Grains of the
 * input are overlap-added on Hann windows; each is taken from where it best
 * continues the one before, near its place in time, so the waveform has no
 * seams. ffmpeg's atempo does the same for the server's render.
 */
export function stretchSound(
  planar: Float32Array,
  channels: number,
  frames: number,
  sampleRate: number,
): Float32Array {
  const input = planar.length / channels;
  const out = new Float32Array(frames * channels);
  if (input === 0 || frames === 0) {
    return out;
  }
  const speed = input / frames;
  const grain = 2 * Math.max(2, Math.round((GRAIN_SECONDS / 2) * sampleRate));
  const hop = grain / 2;
  const reach = Math.round(SEARCH_SECONDS * sampleRate);
  // A periodic Hann window: at half overlap, neighbours add up to exactly one.
  const window = new Float32Array(grain);
  for (let index = 0; index < grain; index += 1) {
    window[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / grain);
  }
  const mono = new Float32Array(input);
  for (let channel = 0; channel < channels; channel += 1) {
    const plane = planar.subarray(channel * input, (channel + 1) * input);
    for (let index = 0; index < input; index += 1) {
      mono[index]! += plane[index]! / channels;
    }
  }
  const weight = new Float32Array(frames + grain);
  const sums = Array.from({ length: channels }, () => new Float32Array(frames + grain));
  let previous = 0;
  for (let step = 0, at = 0; at < frames; step += 1, at += hop) {
    const nominal = Math.round(step * hop * speed);
    const position =
      step === 0 ? 0 : bestContinuation(mono, previous + hop, nominal, reach, hop, input);
    for (let channel = 0; channel < channels; channel += 1) {
      const plane = planar.subarray(channel * input, (channel + 1) * input);
      const sum = sums[channel]!;
      for (let index = 0; index < grain && position + index < input; index += 1) {
        sum[at + index]! += plane[position + index]! * window[index]!;
      }
    }
    for (let index = 0; index < grain; index += 1) {
      weight[at + index]! += window[index]!;
    }
    previous = position;
  }
  for (let channel = 0; channel < channels; channel += 1) {
    const sum = sums[channel]!;
    const plane = out.subarray(channel * frames, (channel + 1) * frames);
    for (let index = 0; index < frames; index += 1) {
      // Only the very first samples have less than a full window's weight.
      plane[index] = sum[index]! / Math.max(weight[index]!, 1e-3);
    }
  }
  return out;
}

/**
 * Where near `nominal` the input best matches the sound at `natural`, the
 * samples that would have followed the last grain, over `length` samples.
 */
function bestContinuation(
  mono: Float32Array,
  natural: number,
  nominal: number,
  reach: number,
  length: number,
  input: number,
): number {
  const last = input - length;
  if (natural > last || last < 0) {
    return Math.max(0, Math.min(nominal, input - 1));
  }
  let best = Math.max(0, Math.min(nominal, last));
  let bestScore = Number.NEGATIVE_INFINITY;
  const from = Math.max(0, nominal - reach);
  const to = Math.min(last, nominal + reach);
  for (let candidate = from; candidate <= to; candidate += SEARCH_STEP) {
    let product = 0;
    let energy = 1e-9;
    for (let index = 0; index < length; index += SEARCH_STEP) {
      const value = mono[candidate + index]!;
      product += value * mono[natural + index]!;
      energy += value * value;
    }
    const score = product / Math.sqrt(energy);
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}
