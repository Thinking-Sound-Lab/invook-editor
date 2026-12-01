// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The web editor's cut: which spans of each uploaded video play, and the order
 * the videos play in. It is the timeline's clips in a shape that is easy to
 * draw and edit, because each video keeps its spans in source order. The
 * functions here are pure; the editor keeps each result for undo.
 */

export type Span = { readonly start: number; readonly end: number };

export type CutSource = {
  readonly id: string;
  readonly durationSeconds: number;
  readonly fps: number | null;
};

export type Cut = {
  /** Every video, in the order they play. A video with no kept spans plays nothing. */
  readonly order: readonly string[];
  /** Each video's kept spans, in source order, apart from each other. */
  readonly kept: Readonly<Record<string, readonly Span[]>>;
};

export type CutClip = { readonly sourceId: string; readonly in: number; readonly out: number };

export type Word = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
  readonly retake?: boolean;
};

/** No kept span is made shorter than this by dragging an edge. */
export const MIN_SPAN_SECONDS = 0.1;
/** Spans closer than this are one span. */
const TOUCH_SECONDS = 0.001;
/** Gaps shorter than this are not drawn or offered back. */
const MIN_GAP_SECONDS = 0.01;

export function cutFromClips(sources: readonly CutSource[], clips: readonly CutClip[]): Cut {
  const known = new Set(sources.map((source) => source.id));
  const order: string[] = [];
  for (const clip of clips) {
    if (known.has(clip.sourceId) && !order.includes(clip.sourceId)) {
      order.push(clip.sourceId);
    }
  }
  for (const source of sources) {
    if (!order.includes(source.id)) {
      order.push(source.id);
    }
  }
  const kept: Record<string, Span[]> = {};
  for (const source of sources) {
    kept[source.id] = merge(
      clips
        .filter((clip) => clip.sourceId === source.id)
        .map((clip) => ({ start: clip.in, end: Math.min(clip.out, source.durationSeconds) })),
    );
  }
  return { order, kept };
}

export function clipsFromCut(cut: Cut): CutClip[] {
  return cut.order.flatMap((sourceId) =>
    (cut.kept[sourceId] ?? []).map((span) => ({
      sourceId,
      in: round3(span.start),
      out: round3(span.end),
    })),
  );
}

/** Whether a video still plays in full, as uploaded, so the rough cut has not run on it. */
export function isUncut(cut: Cut, source: CutSource): boolean {
  const spans = cut.kept[source.id] ?? [];
  const only = spans[0];
  return (
    spans.length === 1 &&
    only !== undefined &&
    only.start <= TOUCH_SECONDS &&
    only.end >= source.durationSeconds - 0.05
  );
}

export function sameCut(left: Cut, right: Cut): boolean {
  return JSON.stringify(clipsFromCut(left)) === JSON.stringify(clipsFromCut(right));
}

export type PlacedSpan = Span & {
  readonly sourceId: string;
  /** The span's index among its video's kept spans. */
  readonly index: number;
  readonly outputStart: number;
  readonly outputEnd: number;
};

/** Every kept span in playing order, with where it starts and ends in the finished video. */
export function placeCut(cut: Cut): PlacedSpan[] {
  let cursor = 0;
  const placed: PlacedSpan[] = [];
  for (const sourceId of cut.order) {
    (cut.kept[sourceId] ?? []).forEach((span, index) => {
      const outputStart = cursor;
      cursor += span.end - span.start;
      placed.push({ ...span, sourceId, index, outputStart, outputEnd: cursor });
    });
  }
  return placed;
}

export function cutDuration(cut: Cut): number {
  return placeCut(cut).reduce((total, span) => total + (span.end - span.start), 0);
}

/** The video and source time shown at a time in the finished video, or null past its end. */
export function outputToSource(
  placed: readonly PlacedSpan[],
  time: number,
): { readonly span: PlacedSpan; readonly position: number; readonly time: number } | null {
  const last = placed.at(-1);
  if (!last || time < 0) {
    return null;
  }
  const position = placed.findIndex((span) => time >= span.outputStart && time < span.outputEnd);
  if (position === -1) {
    return time <= last.outputEnd + TOUCH_SECONDS
      ? { span: last, position: placed.length - 1, time: last.end }
      : null;
  }
  const span = placed[position]!;
  return { span, position, time: span.start + (time - span.outputStart) };
}

/**
 * Where a source time lands in the finished video. A time in a removed part
 * lands where playing resumes after it.
 */
export function sourceToOutput(
  placed: readonly PlacedSpan[],
  sourceId: string,
  time: number,
): number {
  let resume: number | null = null;
  for (const span of placed) {
    if (span.sourceId !== sourceId) {
      continue;
    }
    if (time >= span.start && time <= span.end) {
      return span.outputStart + (time - span.start);
    }
    if (span.start > time && resume === null) {
      resume = span.outputStart;
    }
  }
  if (resume !== null) {
    return resume;
  }
  let end = 0;
  for (const span of placed) {
    if (span.sourceId === sourceId) {
      end = span.outputEnd;
    }
  }
  return end;
}

/** The parts of a video the cut leaves out. */
export function gapsOf(cut: Cut, source: CutSource): Span[] {
  const gaps: Span[] = [];
  let cursor = 0;
  for (const span of cut.kept[source.id] ?? []) {
    if (span.start - cursor > MIN_GAP_SECONDS) {
      gaps.push({ start: cursor, end: span.start });
    }
    cursor = Math.max(cursor, span.end);
  }
  if (source.durationSeconds - cursor > MIN_GAP_SECONDS) {
    gaps.push({ start: cursor, end: source.durationSeconds });
  }
  return gaps;
}

/**
 * Move one edge of a kept span to a source time. It stops at the neighbouring
 * span and the ends of the video, and never makes the span shorter than
 * MIN_SPAN_SECONDS. An edge moved onto its neighbour joins the two.
 */
export function moveEdge(
  cut: Cut,
  source: CutSource,
  index: number,
  side: "start" | "end",
  time: number,
): Cut {
  const spans = cut.kept[source.id] ?? [];
  const span = spans[index];
  if (!span) {
    return cut;
  }
  const previous = spans[index - 1];
  const next = spans[index + 1];
  const moved =
    side === "start"
      ? { start: clamp(time, previous?.end ?? 0, span.end - MIN_SPAN_SECONDS), end: span.end }
      : {
          start: span.start,
          end: clamp(time, span.start + MIN_SPAN_SECONDS, next?.start ?? source.durationSeconds),
        };
  return withSpans(
    cut,
    source.id,
    spans.map((item, at) => (at === index ? moved : item)),
  );
}

/** The edge's time after stepping whole frames, snapped to the video's frame grid. */
export function stepFrames(time: number, source: CutSource, frames: number): number {
  const frame = frameSeconds(source);
  return round3((Math.round(time / frame) + frames) * frame);
}

export function frameSeconds(source: CutSource): number {
  return 1 / (source.fps && source.fps > 0 ? source.fps : 30);
}

/** Put a removed part back. */
export function restoreGap(cut: Cut, sourceId: string, gap: Span): Cut {
  return withSpans(cut, sourceId, [...(cut.kept[sourceId] ?? []), gap]);
}

/** Take one kept span out of the cut. */
export function removeSpan(cut: Cut, sourceId: string, index: number): Cut {
  return withSpans(
    cut,
    sourceId,
    (cut.kept[sourceId] ?? []).filter((_, at) => at !== index),
  );
}

/** Play a video one place earlier (-1) or later (+1). */
export function moveSource(cut: Cut, sourceId: string, step: -1 | 1): Cut {
  const from = cut.order.indexOf(sourceId);
  const to = from + step;
  if (from === -1 || to < 0 || to >= cut.order.length) {
    return cut;
  }
  const order = [...cut.order];
  order.splice(from, 1);
  order.splice(to, 0, sourceId);
  return { ...cut, order };
}

/** A short name for what a removed part held: a retake, the filler said, the words, or a pause. */
export function gapLabel(
  words: readonly Word[] | null,
  gap: Span,
  durationSeconds: number,
): string {
  const inside = (words ?? []).filter(
    (word) => word.start >= gap.start - 0.02 && word.end <= gap.end + 0.02,
  );
  if (inside.length > 0) {
    const said = inside.map((word) => word.text).join(" ");
    const short = said.length > 28 ? `${said.slice(0, 27)}…` : said;
    if (inside.some((word) => word.retake)) {
      return `Retake “${short}”`;
    }
    return inside.every((word) => word.filler) ? short : `“${short}”`;
  }
  const seconds = `${(gap.end - gap.start).toFixed(1)}s`;
  if (gap.start <= MIN_GAP_SECONDS) {
    return `${seconds} before speaking`;
  }
  if (gap.end >= durationSeconds - MIN_GAP_SECONDS) {
    return `${seconds} after speaking`;
  }
  return `${seconds} pause`;
}

export type Segment = {
  readonly kind: "kept" | "gap";
  readonly sourceId: string;
  /** Index among the video's kept spans, or among its gaps. */
  readonly index: number;
  readonly start: number;
  readonly end: number;
  readonly x: number;
  readonly width: number;
  /** Where a kept span starts in the finished video. */
  readonly outputStart: number;
};

export type Block = {
  readonly sourceId: string;
  /** 1-based place in the playing order. */
  readonly place: number;
  readonly x: number;
  readonly width: number;
  readonly segments: readonly Segment[];
};

export type Layout = { readonly blocks: readonly Block[]; readonly width: number };

/** Width of a removed part when cut parts are hidden: a mark wide enough to tap. */
export const FOLDED_GAP_PX = 12;
/** Space between two videos on the strip. */
export const BLOCK_GAP_PX = 16;

/**
 * Where everything sits on the timeline strip: each video in playing order,
 * its kept spans and removed parts side by side in source order. Removed parts
 * are drawn to scale when shown, or folded to a thin marker.
 */
export function layoutCut(
  cut: Cut,
  sources: readonly CutSource[],
  pixelsPerSecond: number,
  showRemoved: boolean,
): Layout {
  const placed = placeCut(cut);
  const blocks: Block[] = [];
  let x = 0;
  cut.order.forEach((sourceId, place) => {
    const source = sources.find((item) => item.id === sourceId);
    if (!source) {
      return;
    }
    const pieces: { kind: "kept" | "gap"; index: number; span: Span }[] = [
      ...(cut.kept[sourceId] ?? []).map((span, index) => ({ kind: "kept" as const, index, span })),
      ...gapsOf(cut, source).map((span, index) => ({ kind: "gap" as const, index, span })),
    ].sort((left, right) => left.span.start - right.span.start);
    const segments: Segment[] = [];
    const blockX = x;
    for (const piece of pieces) {
      const length = piece.span.end - piece.span.start;
      const width = piece.kind === "kept" || showRemoved ? length * pixelsPerSecond : FOLDED_GAP_PX;
      const outputStart =
        piece.kind === "kept"
          ? (placed.find((span) => span.sourceId === sourceId && span.index === piece.index)
              ?.outputStart ?? 0)
          : 0;
      segments.push({
        kind: piece.kind,
        sourceId,
        index: piece.index,
        start: piece.span.start,
        end: piece.span.end,
        x,
        width,
        outputStart,
      });
      x += width;
    }
    blocks.push({ sourceId, place: place + 1, x: blockX, width: x - blockX, segments });
    x += BLOCK_GAP_PX;
  });
  return { blocks, width: Math.max(0, x - BLOCK_GAP_PX) };
}

/** The strip position of a time in the finished video. */
export function outputToX(layout: Layout, time: number): number {
  let last: Segment | null = null;
  for (const block of layout.blocks) {
    for (const segment of block.segments) {
      if (segment.kind !== "kept") {
        continue;
      }
      const length = segment.end - segment.start;
      if (time >= segment.outputStart && time < segment.outputStart + length) {
        return segment.x + ((time - segment.outputStart) / length) * segment.width;
      }
      last = segment;
    }
  }
  return last ? last.x + last.width : 0;
}

/** The segment under a strip position, if any. */
export function segmentAt(layout: Layout, x: number): Segment | null {
  for (const block of layout.blocks) {
    if (x < block.x || x > block.x + block.width) {
      continue;
    }
    for (const segment of block.segments) {
      if (x >= segment.x && x <= segment.x + segment.width) {
        return segment;
      }
    }
  }
  return null;
}

/** The source time at a strip position inside a segment. */
export function segmentTime(segment: Segment, x: number): number {
  const fraction = segment.width > 0 ? (x - segment.x) / segment.width : 0;
  return segment.start + clamp(fraction, 0, 1) * (segment.end - segment.start);
}

function withSpans(cut: Cut, sourceId: string, spans: readonly Span[]): Cut {
  return { ...cut, kept: { ...cut.kept, [sourceId]: merge(spans) } };
}

function merge(spans: readonly Span[]): Span[] {
  const ordered = spans
    .filter((span) => span.end - span.start > 0)
    .map((span) => ({ start: span.start, end: span.end }))
    .sort((left, right) => left.start - right.start);
  const merged: { start: number; end: number }[] = [];
  for (const span of ordered) {
    const last = merged.at(-1);
    if (last && span.start <= last.end + TOUCH_SECONDS) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push(span);
    }
  }
  return merged;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
