// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  LEAD_PAD_SECONDS,
  TAIL_PAD_SECONDS,
  labelSpeech,
  planFirstDraft,
  type Pacing,
  type DraftSpan,
  type RetakeCut,
  type SpeechToken,
  type Transcript,
} from "./cut-words.js";

/**
 * Where a piece of the story starts: a word of one source, as an index into
 * `labelSpeech(transcript)`. A piece runs up to the next start in the same
 * source, so a start the order leaves out stays with the piece before it.
 */
export type StoryStart = { readonly sourceId: string; readonly word: number };

/** What a language model made of the recordings for one video. */
export type StoryPlan = {
  /** What the speaker tells the viewer, in a sentence or two. */
  readonly summary: string;
  /** What was moved and why, or that the recorded order stays. */
  readonly changes: string;
  /** Words each source would not keep: retakes, false starts, stumbles and asides. */
  readonly cuts: Readonly<Record<string, readonly RetakeCut[]>>;
  /** The pieces of the story in the order they play. */
  readonly order: readonly StoryStart[];
};

export type StorySource = {
  readonly id: string;
  readonly transcript: Transcript;
  readonly pacing?: Pacing;
  readonly durationSeconds: number;
  /** Words to drop as retakes, as in `planFirstDraft`. */
  readonly retakes?: readonly RetakeCut[];
  /** Silence from the sound level, cut out of the kept speech as in `planFirstDraft`. */
  readonly quiet?: readonly { readonly start: number; readonly end: number }[];
};

export type StoryClip = {
  readonly sourceId: string;
  readonly start: number;
  readonly end: number;
};

export type StoryCut = {
  /** Every clip in playing order. */
  readonly clips: readonly StoryClip[];
  /** Each source's kept spans in source order, for listing what was removed. */
  readonly kept: Readonly<Record<string, readonly DraftSpan[]>>;
  /** Whether anything plays earlier than it was recorded. */
  readonly reordered: boolean;
};

/** Slivers shorter than this, left where a piece is split, are too short to hear. */
const MIN_PIECE_SECONDS = 0.04;

type Piece = { sourceId: string; from: number; to: number };

type Known = {
  readonly index: number;
  readonly tokens: readonly SpeechToken[];
  readonly spans: readonly DraftSpan[];
  readonly durationSeconds: number;
};

/**
 * The tight cut of several sources, played in story order. Each source is cut
 * from its words as `planFirstDraft` cuts it, then split only where the order
 * jumps, so speech that still plays in sequence keeps its natural flow.
 *
 * Without an order, or for speech the order leaves out, the recorded order
 * holds: words before a source's first listed start play just before it, and
 * a source the order never names plays where it was recorded, before the
 * first piece of any source recorded after it.
 */
export function planStoryCut(
  sources: readonly StorySource[],
  order: readonly StoryStart[] = [],
): StoryCut {
  const known = new Map<string, Known>();
  sources.forEach((source, index) => {
    known.set(source.id, {
      index,
      tokens: labelSpeech(source.transcript, source.retakes),
      spans: keptSpans(source),
      durationSeconds: source.durationSeconds,
    });
  });
  const pieces = joinContinuing(piecesOf(playOrder(sources, known, order), known));
  const clips: StoryClip[] = [];
  for (const piece of pieces) {
    const entry = known.get(piece.sourceId)!;
    const { low, high } = pieceWindow(entry, piece);
    for (const span of entry.spans) {
      const start = Math.max(span.start, low);
      const end = Math.min(span.end, high);
      if (end - start >= MIN_PIECE_SECONDS) {
        clips.push({ sourceId: piece.sourceId, start: round3(start), end: round3(end) });
      }
    }
  }
  const kept: Record<string, DraftSpan[]> = {};
  for (const source of sources) {
    kept[source.id] = clips
      .filter((clip) => clip.sourceId === source.id)
      .map((clip) => ({ start: clip.start, end: clip.end }))
      .sort((left, right) => left.start - right.start);
  }
  return { clips, kept, reordered: isReordered(pieces, known) };
}

function keptSpans(source: StorySource): readonly DraftSpan[] {
  try {
    return planFirstDraft(source.transcript, source.durationSeconds, {
      ...(source.pacing ? { pacing: source.pacing } : {}),
      ...(source.retakes ? { retakes: source.retakes } : {}),
      ...(source.quiet ? { quiet: source.quiet } : {}),
    }).spans;
  } catch {
    // No words, or nothing left to keep once the retakes are out.
    return [];
  }
}

/** Every start once, in playing order, with the starts the order left out put back. */
function playOrder(
  sources: readonly StorySource[],
  known: ReadonlyMap<string, Known>,
  order: readonly StoryStart[],
): StoryStart[] {
  const play: StoryStart[] = [];
  const seen = new Set<string>();
  for (const start of order) {
    const entry = known.get(start.sourceId);
    const word = Math.floor(start.word);
    if (!entry || !(word >= 0 && word < entry.tokens.length)) {
      continue;
    }
    const key = `${start.sourceId}:${word}`;
    if (!seen.has(key)) {
      seen.add(key);
      play.push({ sourceId: start.sourceId, word });
    }
  }
  for (const source of sources) {
    if (known.get(source.id)!.tokens.length === 0) {
      continue;
    }
    const listed = play.filter((start) => start.sourceId === source.id);
    if (listed.some((start) => start.word === 0)) {
      continue;
    }
    const first = listed.reduce<StoryStart | null>(
      (earliest, start) => (earliest === null || start.word < earliest.word ? start : earliest),
      null,
    );
    let at = first ? play.indexOf(first) : -1;
    if (at === -1) {
      // Never named: before the first piece of a source recorded after this one.
      const own = known.get(source.id)!.index;
      at = play.findIndex((start) => known.get(start.sourceId)!.index > own);
    }
    play.splice(at === -1 ? play.length : at, 0, { sourceId: source.id, word: 0 });
  }
  return play;
}

function piecesOf(play: readonly StoryStart[], known: ReadonlyMap<string, Known>): Piece[] {
  const starts = new Map<string, number[]>();
  for (const start of play) {
    starts.set(start.sourceId, [...(starts.get(start.sourceId) ?? []), start.word]);
  }
  for (const list of starts.values()) {
    list.sort((left, right) => left - right);
  }
  return play.map((start) => {
    const next = starts.get(start.sourceId)!.find((word) => word > start.word);
    const count = known.get(start.sourceId)!.tokens.length;
    return { sourceId: start.sourceId, from: start.word, to: (next ?? count) - 1 };
  });
}

/** Pieces that follow each other in the recording and in the order play as one. */
function joinContinuing(pieces: readonly Piece[]): Piece[] {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    if (last && last.sourceId === piece.sourceId && piece.from === last.to + 1) {
      last.to = piece.to;
    } else {
      joined.push({ ...piece });
    }
  }
  return joined;
}

/**
 * The source time a piece may use: from its first word, less the lead padding,
 * to its last word, plus the tail padding, stopping where a neighbouring
 * word's padding begins so no sound plays twice.
 */
function pieceWindow(entry: Known, piece: Piece): { low: number; high: number } {
  const first = entry.tokens[piece.from]!;
  const last = entry.tokens[piece.to]!;
  const before = entry.tokens[piece.from - 1];
  const after = entry.tokens[piece.to + 1];
  return {
    low: before ? splitBetween(before, first).right : 0,
    high: after ? splitBetween(last, after).left : entry.durationSeconds,
  };
}

function splitBetween(
  left: SpeechToken,
  right: SpeechToken,
): { readonly left: number; readonly right: number } {
  const gap = Math.max(0, right.start - left.end);
  if (gap >= TAIL_PAD_SECONDS + LEAD_PAD_SECONDS) {
    return { left: left.end + TAIL_PAD_SECONDS, right: right.start - LEAD_PAD_SECONDS };
  }
  const at = left.end + gap * (TAIL_PAD_SECONDS / (TAIL_PAD_SECONDS + LEAD_PAD_SECONDS));
  return { left: at, right: at };
}

function isReordered(pieces: readonly Piece[], known: ReadonlyMap<string, Known>): boolean {
  let previous = Number.NEGATIVE_INFINITY;
  for (const piece of pieces) {
    const entry = known.get(piece.sourceId)!;
    if (!entry.spans.some((span) => pieceHasSound(entry, piece, span))) {
      continue;
    }
    const rank = entry.index * 1e6 + piece.from;
    if (rank < previous) {
      return true;
    }
    previous = rank;
  }
  return false;
}

function pieceHasSound(entry: Known, piece: Piece, span: DraftSpan): boolean {
  const { low, high } = pieceWindow(entry, piece);
  return Math.min(span.end, high) - Math.max(span.start, low) >= MIN_PIECE_SECONDS;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
