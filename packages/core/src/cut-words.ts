// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { InvookError } from "./errors.js";

export type TranscriptWord = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
};

export type Transcript = {
  readonly words: readonly TranscriptWord[];
};

/** Turns video bytes into word times. The cut harness does not choose how. */
export type CutTranscriber = (video: {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}) => Promise<Transcript>;

const FILLER_WORDS = new Set([
  "um",
  "uh",
  "uhm",
  "umm",
  "uhh",
  "er",
  "erm",
  "ah",
  "ahh",
  "hmm",
  "mm",
  "mmm",
  "mhm",
  "huh",
  "eh",
]);

const FILLER_PHRASES: readonly (readonly string[])[] = [
  ["you", "know"],
  ["i", "mean"],
  ["sort", "of"],
  ["kind", "of"],
  ["uh", "huh"],
];

/** A pause this long before or after "like" marks it as filler. A tight "I like this" stays. */
const LIKE_PAUSE_SECONDS = 0.25;
/** Keep a little audio around a word so a consonant is not clipped. */
const WORD_PAD_SECONDS = 0.06;
/** A gap between kept words longer than this is an air gap and is dropped. */
const AIR_GAP_SECONDS = 0.4;
const MIN_DROP_SECONDS = 0.05;

type Piece = {
  readonly token: string;
  readonly start: number;
  readonly end: number;
};

type Span = {
  start: number;
  end: number;
};

/**
 * Spans to remove so the kept audio is the content words, without filler, silence, or air gaps.
 * Later spans come first so each drop_span still addresses the original file.
 */
export function firstDraftDrops(
  transcript: Transcript,
  durationSeconds: number,
): { readonly start: number; readonly end: number }[] {
  if (!(durationSeconds > 0)) {
    throw new InvookError("E_VALIDATION", "The video has no duration to cut.");
  }
  const pieces = speechPieces(transcript.words);
  if (pieces.length === 0) {
    throw new InvookError(
      "E_VALIDATION",
      "The transcript has no words, so the first draft cannot follow speech.",
    );
  }
  const filler = fillerMask(pieces);
  const fillerSpans = mergeSpans(
    pieces.flatMap((piece, index) =>
      filler[index] ? [{ start: piece.start, end: piece.end }] : [],
    ),
  );
  const content = contentSpans(pieces, filler, fillerSpans, durationSeconds);
  if (content.length === 0) {
    throw new InvookError("E_VALIDATION", "The first draft found no speech to keep.");
  }
  const drops: Span[] = [];
  let cursor = 0;
  for (const span of content) {
    if (span.start - cursor > MIN_DROP_SECONDS) {
      drops.push({ start: cursor, end: span.start });
    }
    cursor = Math.max(cursor, span.end);
  }
  if (durationSeconds - cursor > MIN_DROP_SECONDS) {
    drops.push({ start: cursor, end: durationSeconds });
  }
  return drops
    .map((drop) => ({
      start: round3(drop.start),
      end: round3(Math.min(drop.end, durationSeconds)),
    }))
    .filter((drop) => drop.end > drop.start)
    .sort((left, right) => right.start - left.start);
}

function speechPieces(words: readonly TranscriptWord[]): Piece[] {
  return words
    .filter((word) => word.end > word.start && word.text.trim().length > 0)
    .sort((left, right) => left.start - right.start || left.end - right.end)
    .flatMap((word) =>
      tokens(word.text).map((token) => ({ token, start: word.start, end: word.end })),
    );
}

function fillerMask(pieces: readonly Piece[]): boolean[] {
  const mask = pieces.map((piece) => FILLER_WORDS.has(piece.token));
  for (let index = 0; index < pieces.length; index += 1) {
    for (const phrase of FILLER_PHRASES) {
      if (index + phrase.length > pieces.length) {
        continue;
      }
      const matches = phrase.every((token, offset) => pieces[index + offset]?.token === token);
      if (!matches) {
        continue;
      }
      for (let offset = 0; offset < phrase.length; offset += 1) {
        mask[index + offset] = true;
      }
    }
  }
  for (let index = 0; index < pieces.length; index += 1) {
    const piece = pieces[index];
    if (!piece || piece.token !== "like" || mask[index]) {
      continue;
    }
    const earlier = index === 0 ? undefined : pieces[index - 1];
    const later = index === pieces.length - 1 ? undefined : pieces[index + 1];
    const before = earlier ? piece.start - earlier.end : Number.POSITIVE_INFINITY;
    const after = later ? later.start - piece.end : Number.POSITIVE_INFINITY;
    if (before >= LIKE_PAUSE_SECONDS || after >= LIKE_PAUSE_SECONDS) {
      mask[index] = true;
    }
  }
  return mask;
}

function contentSpans(
  pieces: readonly Piece[],
  filler: readonly boolean[],
  fillerSpans: readonly Span[],
  durationSeconds: number,
): Span[] {
  const kept: Span[] = [];
  let previousWordEnd = Number.NEGATIVE_INFINITY;
  let previousPiece: Piece | null = null;
  for (let index = 0; index < pieces.length; index += 1) {
    if (filler[index]) {
      continue;
    }
    const piece = pieces[index]!;
    if (previousPiece && previousPiece.start === piece.start && previousPiece.end === piece.end) {
      continue;
    }
    previousPiece = piece;
    let start = Math.max(0, piece.start - WORD_PAD_SECONDS);
    let end = Math.min(durationSeconds, piece.end + WORD_PAD_SECONDS);
    for (const span of fillerSpans) {
      if (span.end <= start || span.start >= end) {
        continue;
      }
      if (span.start <= piece.start) {
        start = Math.max(start, span.end);
      }
      if (span.end >= piece.end) {
        end = Math.min(end, span.start);
      }
    }
    if (!(end > start)) {
      continue;
    }
    const last = kept.at(-1);
    const gap = piece.start - previousWordEnd;
    const crossesFiller = fillerSpans.some(
      (span) => span.start < piece.start && span.end > previousWordEnd,
    );
    if (last && gap <= AIR_GAP_SECONDS && !crossesFiller) {
      last.end = Math.max(last.end, end);
    } else {
      kept.push({ start, end });
    }
    previousWordEnd = piece.end;
  }
  return kept;
}

function mergeSpans(spans: readonly Span[]): Span[] {
  const ordered = [...spans].sort((left, right) => left.start - right.start);
  const merged: Span[] = [];
  for (const span of ordered) {
    const last = merged.at(-1);
    if (last && span.start <= last.end + 0.05) {
      last.end = Math.max(last.end, span.end);
    } else {
      merged.push({ start: span.start, end: span.end });
    }
  }
  return merged;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
