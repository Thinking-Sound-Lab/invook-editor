// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { z } from "zod";
import { TimelineEditError } from "./errors.js";
import type { LayerTrack } from "./layer-math.js";
import {
  applyLayerEdit,
  isLayerEdit,
  layerEditSchemas,
  layerTrackSchema,
  type LayerEdit,
} from "./layers.js";

export { TimelineEditError };

/**
 * The edit, kept apart from the media. A timeline lists which parts of which
 * source videos play, in order. Edits change this document; the video is
 * rendered from it once, so a chain of edits never re-encodes a re-encode.
 *
 * Times are seconds. `in` and `out` are source times. Output time is the
 * position in the rendered video, the time a person sees in the preview.
 */

const idSchema = z.string().trim().min(1).max(128);
const secondsSchema = z.number().finite().nonnegative();

/** Clips shorter than this are dropped: they are too short to see or hear. */
export const MIN_CLIP_SECONDS = 0.04;
/** Neighbouring clips from one source closer than this are one clip. */
const JOIN_EPSILON = 0.001;

export const timelineClipSchema = z
  .object({
    id: idSchema,
    sourceId: idSchema,
    in: secondsSchema,
    out: secondsSchema,
  })
  .refine((clip) => clip.out > clip.in, { message: "A clip has to end after it starts." });

export const videoTrackSchema = z.object({
  id: idSchema,
  kind: z.literal("video"),
  clips: z.array(timelineClipSchema),
});

/**
 * The video track plays the cut. Layer tracks follow it in layer order (ADR
 * 0046): each holds items of any kind, pinned to source time, and later tracks
 * are drawn on top.
 */
export const timelineTrackSchema = z.discriminatedUnion("kind", [
  videoTrackSchema,
  layerTrackSchema,
]);

export const timelineSchema = z.object({
  version: z.literal(1),
  revision: z.number().int().nonnegative(),
  tracks: z.array(timelineTrackSchema).min(1),
});

export type TimelineClip = z.infer<typeof timelineClipSchema>;
export type VideoTrack = z.infer<typeof videoTrackSchema>;
export type Timeline = z.infer<typeof timelineSchema>;

export type TimelineSource = {
  readonly id: string;
  readonly durationSeconds: number;
};

const spanSchema = z.object({ start: secondsSchema, end: secondsSchema });

export const timelineEditSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("keep_source_spans"),
    sourceId: idSchema,
    spans: z.array(spanSchema).min(1),
  }),
  z.object({
    op: z.literal("remove_source_range"),
    sourceId: idSchema,
    start: secondsSchema,
    end: secondsSchema,
  }),
  z.object({
    op: z.literal("restore_source_range"),
    sourceId: idSchema,
    start: secondsSchema,
    end: secondsSchema,
  }),
  z.object({
    op: z.literal("remove_output_range"),
    start: secondsSchema,
    end: secondsSchema,
  }),
  z.object({
    op: z.literal("set_clips"),
    clips: z.array(z.object({ sourceId: idSchema, in: secondsSchema, out: secondsSchema })).min(1),
  }),
  ...layerEditSchemas,
]);

export type TimelineEdit = z.infer<typeof timelineEditSchema>;

type Piece = { sourceId: string; in: number; out: number };

/** One video track that plays every source in full, in the order given. */
export function createTimeline(sources: readonly TimelineSource[]): Timeline {
  if (sources.length === 0) {
    throw new TimelineEditError("A timeline needs at least one source video.");
  }
  return withClips(
    { version: 1, revision: 0, tracks: [{ id: "video", kind: "video", clips: [] }] },
    sources.map((source) => ({ sourceId: source.id, in: 0, out: source.durationSeconds })),
    0,
  );
}

/** Start a timeline with this source, or play it in full after everything already there. */
export function appendSource(timeline: Timeline | null, source: TimelineSource): Timeline {
  if (!timeline) {
    return createTimeline([source]);
  }
  const pieces = videoClips(timeline).map((clip) => ({
    sourceId: clip.sourceId,
    in: clip.in,
    out: clip.out,
  }));
  if (pieces.some((piece) => piece.sourceId === source.id)) {
    throw new TimelineEditError(`${source.id} is already on the timeline.`);
  }
  return withClips(
    timeline,
    [...pieces, { sourceId: source.id, in: 0, out: source.durationSeconds }],
    timeline.revision + 1,
  );
}

export function readTimeline(value: unknown): Timeline {
  return timelineSchema.parse(value);
}

export function videoClips(timeline: Timeline): readonly TimelineClip[] {
  return videoTrack(timeline).clips;
}

export function timelineDuration(timeline: Timeline): number {
  return round3(videoClips(timeline).reduce((total, clip) => total + (clip.out - clip.in), 0));
}

export type PlacedClip = TimelineClip & {
  readonly outputStart: number;
  readonly outputEnd: number;
};

/** Each clip with the output time where it starts and ends. */
export function placeClips(timeline: Timeline): PlacedClip[] {
  let cursor = 0;
  return videoClips(timeline).map((clip) => {
    const outputStart = cursor;
    cursor += clip.out - clip.in;
    return { ...clip, outputStart: round3(outputStart), outputEnd: round3(cursor) };
  });
}

/** The source frame shown at an output time, or null past the end. */
export function outputToSource(
  timeline: Timeline,
  outputTime: number,
): { readonly sourceId: string; readonly sourceTime: number } | null {
  const placed = placeClips(timeline);
  const clip =
    placed.find((item) => outputTime >= item.outputStart && outputTime < item.outputEnd) ??
    (outputTime === placed.at(-1)?.outputEnd ? placed.at(-1) : undefined);
  if (!clip) {
    return null;
  }
  return { sourceId: clip.sourceId, sourceTime: round3(clip.in + (outputTime - clip.outputStart)) };
}

/**
 * Apply edits in order and return the next revision.
 * Throws TimelineEditError with a sentence a person or an agent can act on.
 */
export function applyTimelineEdits(
  timeline: Timeline,
  edits: readonly TimelineEdit[],
  sources: readonly TimelineSource[],
): Timeline {
  const durations = new Map(sources.map((source) => [source.id, source.durationSeconds]));
  let pieces: Piece[] = videoClips(timeline).map((clip) => ({
    sourceId: clip.sourceId,
    in: clip.in,
    out: clip.out,
  }));
  let layers: LayerTrack[] = [...layerTracks(timeline)];
  for (const edit of edits) {
    if (isLayerEdit(edit)) {
      layers = applyLayerEdit(layers, edit, durations);
    } else {
      pieces = normalize(applyEdit(pieces, edit, durations));
    }
  }
  if (pieces.length === 0) {
    throw new TimelineEditError("That edit would leave nothing on the timeline.");
  }
  return withClips(withLayers(timeline, layers), pieces, timeline.revision + 1);
}

/** The layer tracks, in layer order. */
export function layerTracks(timeline: Timeline): readonly LayerTrack[] {
  return timeline.tracks.filter((track) => track.kind === "layer");
}

/** The timeline with these layer tracks after its video track. */
function withLayers(timeline: Timeline, layers: readonly LayerTrack[]): Timeline {
  return {
    ...timeline,
    tracks: [...timeline.tracks.filter((track) => track.kind === "video"), ...layers],
  };
}

function applyEdit(
  pieces: readonly Piece[],
  edit: Exclude<TimelineEdit, LayerEdit>,
  durations: ReadonlyMap<string, number>,
): Piece[] {
  switch (edit.op) {
    case "keep_source_spans": {
      const duration = sourceDuration(durations, edit.sourceId);
      const spans = mergeRanges(
        edit.spans.map((span) => checkRange(span.start, span.end, duration, edit.sourceId)),
      );
      const kept = spans.map((span) => ({
        sourceId: edit.sourceId,
        in: span.start,
        out: span.end,
      }));
      // The kept spans take the place of the source's first clip.
      const first = pieces.findIndex((piece) => piece.sourceId === edit.sourceId);
      const others = pieces.filter((piece) => piece.sourceId !== edit.sourceId);
      const at = first === -1 ? others.length : first;
      return [...others.slice(0, at), ...kept, ...others.slice(at)];
    }
    case "remove_source_range": {
      const duration = sourceDuration(durations, edit.sourceId);
      const range = checkRange(edit.start, edit.end, duration, edit.sourceId);
      return pieces.flatMap((piece) =>
        piece.sourceId === edit.sourceId ? subtract(piece, range.start, range.end) : [piece],
      );
    }
    case "restore_source_range": {
      const duration = sourceDuration(durations, edit.sourceId);
      const range = checkRange(edit.start, edit.end, duration, edit.sourceId);
      return restore(pieces, edit.sourceId, range);
    }
    case "remove_output_range": {
      if (!(edit.end > edit.start)) {
        throw new TimelineEditError("The end time has to be after the start time.");
      }
      let cursor = 0;
      return pieces.flatMap((piece) => {
        const outputStart = cursor;
        cursor += piece.out - piece.in;
        const from = Math.max(edit.start, outputStart);
        const to = Math.min(edit.end, cursor);
        if (to <= from) {
          return [piece];
        }
        return subtract(piece, piece.in + (from - outputStart), piece.in + (to - outputStart));
      });
    }
    case "set_clips":
      return edit.clips.map((clip) => {
        const duration = sourceDuration(durations, clip.sourceId);
        const range = checkRange(clip.in, clip.out, duration, clip.sourceId);
        return { sourceId: clip.sourceId, in: range.start, out: range.end };
      });
  }
}

/** Put back the parts of a source range no clip already plays, beside their neighbours. */
function restore(
  pieces: readonly Piece[],
  sourceId: string,
  range: { readonly start: number; readonly end: number },
): Piece[] {
  const covered = mergeRanges(
    pieces
      .filter((piece) => piece.sourceId === sourceId)
      .map((piece) => ({ start: piece.in, end: piece.out })),
  );
  let missing = [{ start: range.start, end: range.end }];
  for (const span of covered) {
    missing = missing.flatMap((gap) =>
      subtract({ sourceId, in: gap.start, out: gap.end }, span.start, span.end).map((piece) => ({
        start: piece.in,
        end: piece.out,
      })),
    );
  }
  const result = [...pieces];
  for (const gap of missing) {
    let at = -1;
    let bestOut = Number.NEGATIVE_INFINITY;
    result.forEach((piece, index) => {
      if (
        piece.sourceId === sourceId &&
        piece.out <= gap.start + JOIN_EPSILON &&
        piece.out > bestOut
      ) {
        bestOut = piece.out;
        at = index + 1;
      }
    });
    if (at === -1) {
      const next = result.findIndex((piece) => piece.sourceId === sourceId && piece.in >= gap.end);
      at = next === -1 ? result.length : next;
    }
    result.splice(at, 0, { sourceId, in: gap.start, out: gap.end });
  }
  return result;
}

function subtract(piece: Piece, start: number, end: number): Piece[] {
  if (end <= piece.in || start >= piece.out) {
    return [piece];
  }
  const left = { sourceId: piece.sourceId, in: piece.in, out: Math.max(piece.in, start) };
  const right = { sourceId: piece.sourceId, in: Math.min(piece.out, end), out: piece.out };
  return [left, right].filter((part) => part.out - part.in > 0);
}

/** Drop slivers and join neighbouring clips that continue the same source. */
function normalize(pieces: readonly Piece[]): Piece[] {
  const result: Piece[] = [];
  for (const piece of pieces) {
    if (piece.out - piece.in < MIN_CLIP_SECONDS) {
      continue;
    }
    const last = result.at(-1);
    if (last && last.sourceId === piece.sourceId && Math.abs(last.out - piece.in) <= JOIN_EPSILON) {
      last.out = piece.out;
    } else {
      result.push({ ...piece });
    }
  }
  return result;
}

function withClips(timeline: Timeline, pieces: readonly Piece[], revision: number): Timeline {
  const clips = normalize(pieces).map((piece, index) => ({
    id: `c${index + 1}`,
    sourceId: piece.sourceId,
    in: round3(piece.in),
    out: round3(piece.out),
  }));
  return timelineSchema.parse({
    ...timeline,
    revision,
    tracks: timeline.tracks.map((track) => (track.kind === "video" ? { ...track, clips } : track)),
  });
}

function videoTrack(timeline: Timeline): VideoTrack {
  const track = timeline.tracks.find((item) => item.kind === "video");
  if (!track) {
    throw new TimelineEditError("The timeline has no video track.");
  }
  return track;
}

function sourceDuration(durations: ReadonlyMap<string, number>, sourceId: string): number {
  const duration = durations.get(sourceId);
  if (duration === undefined) {
    throw new TimelineEditError(`There is no source video called ${sourceId}.`);
  }
  return duration;
}

function checkRange(
  start: number,
  end: number,
  duration: number,
  sourceId: string,
): { start: number; end: number } {
  if (!(end > start)) {
    throw new TimelineEditError("The end time has to be after the start time.");
  }
  if (start >= duration) {
    throw new TimelineEditError(
      `${sourceId} is ${duration.toFixed(2)} seconds long, so ${start.toFixed(2)} is past its end.`,
    );
  }
  return { start, end: Math.min(end, duration) };
}

function mergeRanges(
  ranges: readonly { readonly start: number; readonly end: number }[],
): { start: number; end: number }[] {
  const ordered = [...ranges].sort((left, right) => left.start - right.start);
  const merged: { start: number; end: number }[] = [];
  for (const range of ordered) {
    const last = merged.at(-1);
    if (last && range.start <= last.end + JOIN_EPSILON) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ start: range.start, end: range.end });
    }
  }
  return merged;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
