// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The web editor's cut: which spans of each uploaded video play, in the order
 * they play. Pieces can play out of the order they were recorded in, as the
 * rough cut's story order puts them. The functions here are pure; the editor
 * keeps each result for undo.
 */

export type Span = { readonly start: number; readonly end: number };

export type CutSource = {
  readonly id: string;
  readonly durationSeconds: number;
  readonly fps: number | null;
};

/** A span of one video that plays, and how fast; no speed is 1. */
export type Piece = Span & { readonly sourceId: string; readonly speed?: number };

/** A piece's playback speed. */
export function speedOf(piece: { readonly speed?: number | undefined }): number {
  return piece.speed ?? 1;
}

/** How long a piece plays in the finished video. */
export function playLength(piece: Piece): number {
  return (piece.end - piece.start) / speedOf(piece);
}

export type Cut = {
  /** What plays, in order. Two pieces of one video never overlap. */
  readonly pieces: readonly Piece[];
  /** Every video: the ones that play, in the order they first play, then the rest. */
  readonly order: readonly string[];
  /**
   * Each video's kept spans, in source order: its pieces, sorted. Pieces that
   * touch are one stretch split by hand, so each part can be trimmed or removed alone.
   */
  readonly kept: Readonly<Record<string, readonly Span[]>>;
};

export type CutClip = {
  readonly sourceId: string;
  readonly in: number;
  readonly out: number;
  readonly speed?: number;
};

export type Word = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
  readonly retake?: boolean;
};

/** No kept span is made shorter than this by dragging an edge. */
export const MIN_SPAN_SECONDS = 0.1;
/** Spans closer than this touch: a split, not a cut. */
const TOUCH_SECONDS = 0.001;
/** Gaps shorter than this are not drawn or offered back. */
const MIN_GAP_SECONDS = 0.01;

export function cutFromClips(sources: readonly CutSource[], clips: readonly CutClip[]): Cut {
  const durations = new Map(sources.map((source) => [source.id, source.durationSeconds]));
  return makeCut(
    sources.map((source) => source.id),
    true,
    clips.flatMap((clip) => {
      const duration = durations.get(clip.sourceId);
      return duration === undefined
        ? []
        : [
            {
              sourceId: clip.sourceId,
              start: clip.in,
              end: Math.min(clip.out, duration),
              ...(clip.speed && clip.speed !== 1 ? { speed: clip.speed } : {}),
            },
          ];
    }),
  );
}

export function clipsFromCut(cut: Cut): CutClip[] {
  return cut.pieces.map((piece) => ({
    sourceId: piece.sourceId,
    in: round3(piece.start),
    out: round3(piece.end),
    ...(speedOf(piece) === 1 ? {} : { speed: speedOf(piece) }),
  }));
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
  /** Playback speed: source seconds per second of the finished video. */
  readonly speed: number;
};

/** Every kept span in playing order, with where it starts and ends in the finished video. */
export function placeCut(cut: Cut): PlacedSpan[] {
  let cursor = 0;
  return cut.pieces.map((piece) => {
    const outputStart = cursor;
    cursor += playLength(piece);
    return {
      start: piece.start,
      end: piece.end,
      sourceId: piece.sourceId,
      index: keptIndex(cut, piece),
      outputStart,
      outputEnd: cursor,
      speed: speedOf(piece),
    };
  });
}

export function cutDuration(cut: Cut): number {
  return cut.pieces.reduce((total, piece) => total + playLength(piece), 0);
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
  return { span, position, time: span.start + (time - span.outputStart) * span.speed };
}

/**
 * Where a source time lands in the finished video. A time in a removed part
 * lands where the video's next kept span (in source time) starts to play.
 */
export function sourceToOutput(
  placed: readonly PlacedSpan[],
  sourceId: string,
  time: number,
): number {
  let resume: PlacedSpan | null = null;
  let latest: PlacedSpan | null = null;
  for (const span of placed) {
    if (span.sourceId !== sourceId) {
      continue;
    }
    if (time >= span.start && time <= span.end) {
      return span.outputStart + (time - span.start) / span.speed;
    }
    if (span.start > time && (resume === null || span.start < resume.start)) {
      resume = span;
    }
    if (latest === null || span.end > latest.end) {
      latest = span;
    }
  }
  return resume?.outputStart ?? latest?.outputEnd ?? 0;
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
 * Move one edge of a kept span to a source time. It stops at the video's
 * neighbouring spans and its ends, and never makes the span shorter than
 * MIN_SPAN_SECONDS. An edge dragged across a cut onto the span that plays next
 * to it joins the two; parts split by hand already touch and stay apart.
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
  const at = pieceAt(cut, source.id, index);
  const pieces = cut.pieces.map((piece, position) =>
    position === at ? { ...piece, ...moved } : piece,
  );
  const neighbour = side === "end" ? next : previous;
  const partner = pieceAt(cut, source.id, side === "end" ? index + 1 : index - 1);
  const closes =
    neighbour !== undefined &&
    partner === at + (side === "end" ? 1 : -1) &&
    speedOf(cut.pieces[partner]!) === speedOf(cut.pieces[at]!) &&
    (side === "end"
      ? span.end < neighbour.start - TOUCH_SECONDS && moved.end >= neighbour.start - TOUCH_SECONDS
      : span.start > neighbour.end + TOUCH_SECONDS && moved.start <= neighbour.end + TOUCH_SECONDS);
  if (!closes) {
    return withPieces(cut, pieces);
  }
  const first = Math.min(at, partner);
  const joined = {
    ...cut.pieces[at]!,
    start: Math.min(moved.start, neighbour.start),
    end: Math.max(moved.end, neighbour.end),
  };
  return withPieces(cut, [...pieces.slice(0, first), joined, ...pieces.slice(first + 2)]);
}

/**
 * Split the piece under a source time in two, so either part can be trimmed or
 * removed on its own. Null when the time is not inside a piece, or so close to
 * an edge that a part would be shorter than MIN_SPAN_SECONDS.
 */
export function splitSpan(cut: Cut, sourceId: string, time: number): Cut | null {
  const at = round3(time);
  const position = cut.pieces.findIndex(
    (piece) =>
      piece.sourceId === sourceId &&
      at >= piece.start + MIN_SPAN_SECONDS &&
      at <= piece.end - MIN_SPAN_SECONDS,
  );
  const piece = cut.pieces[position];
  if (!piece) {
    return null;
  }
  return withPieces(cut, [
    ...cut.pieces.slice(0, position),
    { ...piece, end: at },
    { ...piece, start: at },
    ...cut.pieces.slice(position + 1),
  ]);
}

/** Play one kept span, or with no target every piece of the cut, at a speed. */
export function setSpeed(
  cut: Cut,
  speed: number,
  target?: { readonly sourceId: string; readonly index: number },
): Cut {
  const at = target ? pieceAt(cut, target.sourceId, target.index) : -1;
  if (target && at === -1) {
    return cut;
  }
  return withPieces(
    cut,
    cut.pieces.map((piece, position) => {
      if (target && position !== at) {
        return piece;
      }
      const plain = { sourceId: piece.sourceId, start: piece.start, end: piece.end };
      return speed === 1 ? plain : { ...plain, speed };
    }),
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

/**
 * Put a removed part back: it plays after the piece that ends where it
 * starts, or before the piece that starts where it ends, and joins the two when
 * they play one after the other. A video that plays nothing plays again from
 * the end of the cut.
 */
export function restoreGap(cut: Cut, sourceId: string, gap: Span): Cut {
  const pieces = [...cut.pieces];
  const before = pieces.findIndex(
    (piece) => piece.sourceId === sourceId && Math.abs(piece.end - gap.start) <= TOUCH_SECONDS,
  );
  const after = pieces.findIndex(
    (piece) => piece.sourceId === sourceId && Math.abs(piece.start - gap.end) <= TOUCH_SECONDS,
  );
  if (
    before !== -1 &&
    after === before + 1 &&
    speedOf(pieces[before]!) === speedOf(pieces[after]!)
  ) {
    pieces.splice(before, 2, { ...pieces[before]!, end: pieces[after]!.end });
  } else if (before !== -1) {
    pieces[before] = { ...pieces[before]!, end: gap.end };
  } else if (after !== -1) {
    pieces[after] = { ...pieces[after]!, start: gap.start };
  } else {
    pieces.push({ sourceId, start: gap.start, end: gap.end });
  }
  return withPieces(cut, pieces);
}

/** Take one kept span out of the cut. */
export function removeSpan(cut: Cut, sourceId: string, index: number): Cut {
  const at = pieceAt(cut, sourceId, index);
  return at === -1
    ? cut
    : withPieces(
        cut,
        cut.pieces.filter((_, position) => position !== at),
      );
}

/**
 * Pieces that play one after another from one video, each later in it than
 * the one before: a stretch of one take. When nothing plays out of order,
 * each video is one stretch.
 */
export function stretchesOf(cut: Cut): Piece[][] {
  const stretches: Piece[][] = [];
  for (const piece of cut.pieces) {
    const stretch = stretches.at(-1);
    const last = stretch?.at(-1);
    if (stretch && last && last.sourceId === piece.sourceId && piece.start >= last.end) {
      stretch.push(piece);
    } else {
      stretches.push([piece]);
    }
  }
  return stretches;
}

/**
 * Play the stretch that holds a kept span one stretch earlier (-1) or later
 * (+1). In a cut in recorded order that moves the whole video.
 */
export function moveStretch(cut: Cut, sourceId: string, index: number, step: -1 | 1): Cut {
  const stretches = stretchesOf(cut);
  const span = cut.kept[sourceId]?.[index];
  const from = stretches.findIndex((stretch) =>
    stretch.some((piece) => piece.sourceId === sourceId && piece.start === span?.start),
  );
  const to = from + step;
  if (from === -1 || to < 0 || to >= stretches.length) {
    return cut;
  }
  const moved = [...stretches];
  [moved[from], moved[to]] = [moved[to]!, moved[from]!];
  return withPieces(cut, moved.flat());
}

/** Where the stretch holding a kept span plays among the stretches, or -1. */
export function stretchPlace(cut: Cut, sourceId: string, index: number): number {
  const span = cut.kept[sourceId]?.[index];
  return stretchesOf(cut).findIndex((stretch) =>
    stretch.some((piece) => piece.sourceId === sourceId && piece.start === span?.start),
  );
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
  /** A kept span's playback speed; 1 for a removed part. */
  readonly speed: number;
};

export type Block = {
  readonly sourceId: string;
  /** Which take this is: the video's 1-based place among the uploads. */
  readonly take: number;
  readonly x: number;
  readonly width: number;
  readonly segments: readonly Segment[];
};

export type Layout = { readonly blocks: readonly Block[]; readonly width: number };

/** Width of a removed part when cut parts are hidden: a mark wide enough to tap. */
export const FOLDED_GAP_PX = 12;
/** Space between two stretches on the strip. */
export const BLOCK_GAP_PX = 16;

/**
 * Where everything sits on the timeline strip: each stretch in playing order,
 * its kept spans with the removed parts beside them. A removed part sits
 * after the piece that ends where it starts, or before the piece that starts
 * where it ends, so a cut in recorded order shows each video whole. Removed
 * parts are drawn to scale when shown, or folded to a thin marker. A video
 * that plays nothing comes last, as one removed part.
 */
export function layoutCut(
  cut: Cut,
  sources: readonly CutSource[],
  pixelsPerSecond: number,
  showRemoved: boolean,
): Layout {
  // At overview scale fixed-width markers alone can exceed a phone screen.
  const markerScale = Math.min(1, pixelsPerSecond / 10);
  const blockGap = BLOCK_GAP_PX * markerScale;
  const placed = placeCut(cut);
  const blocks: Block[] = [];
  let x = 0;
  /** Each video's removed parts, with the kept span each sits beside. */
  const beside = new Map<
    string,
    { gap: Span; index: number; span: number; side: "before" | "after" }[]
  >();
  for (const source of sources) {
    const kept = cut.kept[source.id] ?? [];
    beside.set(
      source.id,
      gapsOf(cut, source).map((gap, index) => {
        const after = kept.findIndex((span) => Math.abs(span.end - gap.start) <= TOUCH_SECONDS);
        return after !== -1
          ? { gap, index, span: after, side: "after" as const }
          : {
              gap,
              index,
              span: kept.findIndex((span) => Math.abs(span.start - gap.end) <= TOUCH_SECONDS),
              side: "before" as const,
            };
      }),
    );
  }
  const block = (sourceId: string, add: (push: Push) => void) => {
    const blockX = x;
    const segments: Segment[] = [];
    add((kind, index, span, outputStart, speed) => {
      // A kept span is as wide as it plays; a removed part shows its source length.
      const length = (span.end - span.start) / speed;
      const width =
        kind === "kept" || showRemoved ? length * pixelsPerSecond : FOLDED_GAP_PX * markerScale;
      segments.push({
        kind,
        sourceId,
        index,
        start: span.start,
        end: span.end,
        x,
        width,
        outputStart,
        speed,
      });
      x += width;
    });
    blocks.push({
      sourceId,
      take: sources.findIndex((source) => source.id === sourceId) + 1,
      x: blockX,
      width: x - blockX,
      segments,
    });
    x += blockGap;
  };
  let at = 0;
  for (const stretch of stretchesOf(cut)) {
    const sourceId = stretch[0]!.sourceId;
    const pieces = placed.slice(at, at + stretch.length);
    at += stretch.length;
    if (!sources.some((source) => source.id === sourceId)) {
      continue;
    }
    const parts = beside.get(sourceId) ?? [];
    block(sourceId, (push) => {
      for (const piece of pieces) {
        for (const part of parts) {
          if (part.span === piece.index && part.side === "before") {
            push("gap", part.index, part.gap, 0, 1);
          }
        }
        push("kept", piece.index, piece, piece.outputStart, piece.speed);
        for (const part of parts) {
          if (part.span === piece.index && part.side === "after") {
            push("gap", part.index, part.gap, 0, 1);
          }
        }
      }
    });
  }
  for (const sourceId of cut.order) {
    const parts = beside.get(sourceId) ?? [];
    if ((cut.kept[sourceId] ?? []).length === 0 && parts.length > 0) {
      block(sourceId, (push) => {
        for (const part of parts) {
          push("gap", part.index, part.gap, 0, 1);
        }
      });
    }
  }
  return { blocks, width: Math.max(0, x - blockGap) };
}

type Push = (
  kind: "kept" | "gap",
  index: number,
  span: Span,
  outputStart: number,
  speed: number,
) => void;

/** The strip position of a time in the finished video. */
export function outputToX(layout: Layout, time: number): number {
  let last: Segment | null = null;
  for (const block of layout.blocks) {
    for (const segment of block.segments) {
      if (segment.kind !== "kept") {
        continue;
      }
      const length = (segment.end - segment.start) / segment.speed;
      if (time >= segment.outputStart && time < segment.outputStart + length) {
        return segment.x + ((time - segment.outputStart) / length) * segment.width;
      }
      last = segment;
    }
  }
  return last ? last.x + last.width : 0;
}

/** Keep the same fraction of the same segment under the pinch midpoint.
 * Block spacers and folded cuts do not scale like video at editing zooms. */
export function pinchAnchor(layout: Layout, x: number): (next: Layout) => number {
  for (const [i, block] of layout.blocks.entries()) {
    if (x < block.x) {
      if (i === 0) return () => x;
      const prior = layout.blocks[i - 1]!;
      const fraction = (block.x - x) / (block.x - prior.x - prior.width);
      return (next) => {
        const left = next.blocks[i - 1]!;
        const right = next.blocks[i]!;
        return right.x - fraction * (right.x - left.x - left.width);
      };
    }
    for (const [j, segment] of block.segments.entries()) {
      if (x <= segment.x + segment.width && segment.width > 0) {
        const fraction = (x - segment.x) / segment.width;
        return (next) => {
          const target = next.blocks[i]!.segments[j]!;
          return target.x + fraction * target.width;
        };
      }
    }
  }
  return (next) => next.width + x - layout.width;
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

function withPieces(cut: Cut, pieces: readonly Piece[]): Cut {
  return makeCut(cut.order, false, pieces);
}

/**
 * A cut from pieces in playing order. Sound already played is not played
 * again: a piece loses the part an earlier piece of its video covers. Pieces
 * that play one after the other and continue each other in the video join when
 * `join` is set, as the server joins them when it saves; an edit in the editor
 * keeps them apart, as a split, so each part can be trimmed or removed alone.
 */
function makeCut(videos: readonly string[], join: boolean, pieces: readonly Piece[]): Cut {
  const covered = new Map<string, Span[]>();
  const kept: Piece[] = [];
  for (const piece of pieces) {
    let parts: Span[] = [{ start: piece.start, end: piece.end }];
    for (const span of covered.get(piece.sourceId) ?? []) {
      parts = parts.flatMap((part) => subtract(part, span));
    }
    for (const part of parts.filter((item) => item.end - item.start > TOUCH_SECONDS)) {
      const last = kept.at(-1);
      const touches =
        last !== undefined &&
        last.sourceId === piece.sourceId &&
        Math.abs(part.start - last.end) <= TOUCH_SECONDS;
      if (touches && join && speedOf(last) === speedOf(piece)) {
        kept[kept.length - 1] = { ...last, end: part.end };
      } else {
        kept.push({ ...piece, start: touches ? last.end : part.start, end: part.end });
      }
      covered.set(piece.sourceId, [...(covered.get(piece.sourceId) ?? []), part]);
    }
  }
  const order: string[] = [];
  for (const piece of kept) {
    if (!order.includes(piece.sourceId)) {
      order.push(piece.sourceId);
    }
  }
  for (const id of videos) {
    if (!order.includes(id)) {
      order.push(id);
    }
  }
  const byVideo: Record<string, Span[]> = {};
  for (const id of order) {
    byVideo[id] = kept
      .filter((piece) => piece.sourceId === id)
      .map((piece) => ({ start: piece.start, end: piece.end }))
      .sort((left, right) => left.start - right.start);
  }
  return { pieces: kept, order, kept: byVideo };
}

function subtract(part: Span, taken: Span): Span[] {
  if (taken.end <= part.start || taken.start >= part.end) {
    return [part];
  }
  return [
    { start: part.start, end: Math.min(part.end, taken.start) },
    { start: Math.max(part.start, taken.end), end: part.end },
  ].filter((item) => item.end > item.start);
}

/** A piece's index among its video's kept spans. */
function keptIndex(cut: Cut, piece: Piece): number {
  return (cut.kept[piece.sourceId] ?? []).findIndex(
    (span) => Math.abs(span.start - piece.start) <= 1e-9,
  );
}

/** Where a video's kept span plays among the pieces, or -1. */
function pieceAt(cut: Cut, sourceId: string, index: number): number {
  const span = cut.kept[sourceId]?.[index];
  return span
    ? cut.pieces.findIndex(
        (piece) => piece.sourceId === sourceId && Math.abs(piece.start - span.start) <= 1e-9,
      )
    : -1;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), Math.max(low, high));
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
