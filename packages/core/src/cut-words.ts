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

export type DraftSpan = {
  readonly start: number;
  readonly end: number;
};

export type DraftCut = {
  readonly spans: readonly DraftSpan[];
};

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

/** A pause this long on an existing side of "like" marks it as filler. */
const LIKE_PAUSE_SECONDS = 0.25;
/** Words further apart than this are not the filler phrase they spell. */
const PHRASE_GAP_SECONDS = 0.4;
/**
 * Audio kept before a word. The exports and the preview also crossfade 25 ms
 * either side of every cut, so the sound just before this still fades in.
 */
export const LEAD_PAD_SECONDS = 0.02;
/** Audio kept after a word: endings trail off, and word times tend to end early. */
export const TAIL_PAD_SECONDS = 0.04;
/**
 * A gap between kept words longer than this is cut down to the padding, so
 * the next word starts straight after the last one ends (0.06 s apart, with
 * the sound of the two crossfading over the join).
 */
const AIR_GAP_SECONDS = 0.12;

type Piece = {
  readonly token: string;
  /** The word as transcribed, with case and punctuation, when the word is one token. */
  readonly display: string;
  readonly start: number;
  readonly end: number;
};

export type SpeechToken = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
  /** Part of an attempt the speaker made again, a false start, or a stumble. */
  readonly retake?: boolean;
};

/**
 * Words to drop because the speaker said them again or abandoned them:
 * indexes into `labelSpeech(transcript)`, `from` to `to` inclusive.
 */
export type RetakeCut = {
  readonly from: number;
  readonly to: number;
  /** A few words on why, such as "said again at 14.2s". */
  readonly note: string;
};

type Span = {
  start: number;
  end: number;
};

/**
 * Spans to keep so one ffmpeg pass can join the content words.
 * Silence, filler, and air stay outside those spans.
 */
export function planFirstDraft(
  transcript: Transcript,
  durationSeconds: number,
  options: { readonly retakes?: readonly RetakeCut[] } = {},
): DraftCut {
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
  // Retakes go the way of filler: out of the cut, with the air around them.
  const filler = withRetakes(fillerMask(pieces), options.retakes);
  const fillerSpans = mergeSpans(
    pieces.flatMap((piece, index) =>
      filler[index] ? [{ start: piece.start, end: piece.end }] : [],
    ),
  );
  const content = contentSpans(pieces, filler, fillerSpans, durationSeconds);
  const spans = content
    .map((span) => ({
      start: round3(span.start),
      end: round3(Math.min(span.end, durationSeconds)),
    }))
    .filter((span) => span.end > span.start);
  if (spans.length === 0) {
    throw new InvookError("E_VALIDATION", "The first draft found no speech to keep.");
  }
  return { spans };
}

/** The words the first draft reads, in time order, each marked when the draft treats it as filler. */
export function labelSpeech(
  transcript: Transcript,
  retakes: readonly RetakeCut[] = [],
): SpeechToken[] {
  const pieces = speechPieces(transcript.words);
  const filler = fillerMask(pieces);
  const dropped = withRetakes(
    pieces.map(() => false),
    retakes,
  );
  return pieces.map((piece, index) => ({
    text: piece.display,
    start: piece.start,
    end: piece.end,
    filler: filler[index] ?? false,
    ...(dropped[index] ? { retake: true } : {}),
  }));
}

function withRetakes(mask: boolean[], retakes: readonly RetakeCut[] | undefined): boolean[] {
  for (const cut of retakes ?? []) {
    const from = Math.max(0, Math.floor(cut.from));
    const to = Math.min(mask.length - 1, Math.floor(cut.to));
    for (let index = from; index <= to; index += 1) {
      mask[index] = true;
    }
  }
  return mask;
}

function speechPieces(words: readonly TranscriptWord[]): Piece[] {
  return words
    .filter((word) => word.end > word.start && word.text.trim().length > 0)
    .sort((left, right) => left.start - right.start || left.end - right.end)
    .flatMap((word) => splitWord(word));
}

function splitWord(word: TranscriptWord): Piece[] {
  const parts = tokens(word.text);
  const only = parts[0];
  if (!only) {
    return [];
  }
  if (parts.length === 1) {
    return [{ token: only, display: word.text.trim(), start: word.start, end: word.end }];
  }
  const slice = (word.end - word.start) / parts.length;
  return parts.map((token, index) => ({
    token,
    display: token,
    start: word.start + slice * index,
    end: index === parts.length - 1 ? word.end : word.start + slice * (index + 1),
  }));
}

function fillerMask(pieces: readonly Piece[]): boolean[] {
  const mask = pieces.map((piece) => FILLER_WORDS.has(piece.token));
  for (let index = 0; index < pieces.length; index += 1) {
    for (const phrase of FILLER_PHRASES) {
      if (!phraseFits(pieces, index, phrase)) {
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
    const gaps = [
      ...(earlier ? [piece.start - earlier.end] : []),
      ...(later ? [later.start - piece.end] : []),
    ];
    if (gaps.some((gap) => gap >= LIKE_PAUSE_SECONDS)) {
      mask[index] = true;
    }
  }
  return mask;
}

function phraseFits(pieces: readonly Piece[], index: number, phrase: readonly string[]): boolean {
  if (index + phrase.length > pieces.length) {
    return false;
  }
  for (let offset = 0; offset < phrase.length; offset += 1) {
    const piece = pieces[index + offset];
    if (!piece || piece.token !== phrase[offset]) {
      return false;
    }
    if (offset === 0) {
      continue;
    }
    const previous = pieces[index + offset - 1];
    if (!previous || piece.start - previous.end > PHRASE_GAP_SECONDS) {
      return false;
    }
  }
  return true;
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
    const piece = pieces[index];
    if (!piece) {
      continue;
    }
    if (previousPiece && previousPiece.start === piece.start && previousPiece.end === piece.end) {
      continue;
    }
    previousPiece = piece;
    let start = Math.max(0, piece.start - LEAD_PAD_SECONDS);
    let end = Math.min(durationSeconds, piece.end + TAIL_PAD_SECONDS);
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
    .split(/[^\p{L}\p{N}']+/u)
    .filter((token) => token.length > 0);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
