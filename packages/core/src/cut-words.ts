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
/**
 * Silence this long inside kept speech, measured from the sound, is cut too.
 * Word times stretch over pauses (a speech service can time one word at two
 * seconds), so the words alone leave those pauses in.
 */
export const QUIET_CUT_SECONDS = 0.2;
/** A sound level below this share of the speech's level (its 90th percentile) is silence: about -20 dB. */
const QUIET_SHARE = 0.1;
/**
 * Air kept either side of speech where silence is cut by its sound. More than
 * around words, since this edge is where the sound fades, not a word time:
 * endings trail off quietly.
 */
const QUIET_TAIL_SECONDS = 0.08;
const QUIET_LEAD_SECONDS = 0.04;
/** Pieces shorter than this, left after the silence is cut, are too short to hear. */
const MIN_KEPT_SECONDS = 0.08;
/** Kept words before a retake cut that repeat the words after it are checked up to this many. */
const MAX_REPEAT_WORDS = 4;

export const PACING = {
  natural: { threshold: 0.5, lead: 0.08, tail: 0.14, sentence: 0.35 },
  balanced: { threshold: 0.3, lead: 0.06, tail: 0.1, sentence: 0.22 },
  tight: { threshold: 0.18, lead: 0.04, tail: 0.07, sentence: 0.14 },
} as const;
export type Pacing = keyof typeof PACING;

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
  options: {
    readonly pacing?: Pacing;
    readonly retakes?: readonly RetakeCut[];
    /** Silence found from the sound level (`quietSpans`), cut out of the kept speech too. */
    readonly quiet?: readonly Span[];
  } = {},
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
  const fillerSpans = mergeSpans(droppedSpans(pieces, filler));
  const rhythm = options.pacing ? PACING[options.pacing] : null;
  const content = withoutQuiet(
    contentSpans(pieces, filler, fillerSpans, durationSeconds, rhythm, options.quiet),
    options.quiet ?? [],
    rhythm,
    pieces,
  );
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

/**
 * Where each dropped word sits, kept clear of the kept words beside it. A
 * speech service sometimes times a word over the next one, and a dropped word
 * stretched like that would otherwise take the kept word with it.
 */
function droppedSpans(pieces: readonly Piece[], dropped: readonly boolean[]): Span[] {
  const spans: Span[] = [];
  pieces.forEach((piece, index) => {
    if (!dropped[index]) {
      return;
    }
    let start = piece.start;
    let end = piece.end;
    for (let before = index - 1; before >= 0; before -= 1) {
      if (!dropped[before]) {
        start = Math.max(start, Math.min(pieces[before]!.end, piece.end));
        break;
      }
    }
    for (let after = index + 1; after < pieces.length; after += 1) {
      if (!dropped[after]) {
        end = Math.min(end, Math.max(pieces[after]!.start, start));
        break;
      }
    }
    if (end > start) {
      spans.push({ start, end });
    }
  });
  return spans;
}

/**
 * Cut silence the sound shows out of the kept spans, leaving the usual air
 * either side of the speech. A span that was only silence goes.
 */
type Rhythm = (typeof PACING)[Pacing];

function withoutQuiet(
  spans: readonly Span[],
  quiet: readonly Span[],
  rhythm: Rhythm | null,
  words: readonly Piece[],
): Span[] {
  const cuts = quiet
    .filter((span) => span.end - span.start >= (rhythm ? rhythm.threshold : QUIET_CUT_SECONDS))
    // A stretched timestamp may contain a pause. Never delete a quiet complete word.
    .filter(
      (span) =>
        !rhythm ||
        (!words.some((w) => w.start >= span.start && w.end <= span.end) &&
          words.some(
            (w) =>
              w.end - w.start >= rhythm.threshold && w.start <= span.start && w.end >= span.end,
          )),
    )
    .map((span) => ({
      start: span.start + (rhythm ? rhythm.tail : QUIET_TAIL_SECONDS),
      end: span.end - (rhythm ? rhythm.lead : QUIET_LEAD_SECONDS),
    }));
  let kept = spans.map((span) => ({ start: span.start, end: span.end }));
  for (const cut of cuts) {
    kept = kept.flatMap((span) =>
      cut.end <= span.start || cut.start >= span.end
        ? [span]
        : [
            { start: span.start, end: Math.min(span.end, cut.start) },
            { start: Math.max(span.start, cut.end), end: span.end },
          ],
    );
  }
  return kept.filter(
    (span) =>
      span.end - span.start >= MIN_KEPT_SECONDS ||
      (rhythm && words.some((word) => word.start >= span.start && word.end <= span.end)),
  );
}

/**
 * Silence from a source's sound level: stretches at least QUIET_CUT_SECONDS
 * long measured against both room noise and the speech level.
 * `levels` holds the loudest sample of each slice, 0 to 255, `perSecond` a second.
 */
export function quietSpans(levels: Uint8Array, perSecond: number): Span[] {
  if (levels.length === 0 || !(perSecond > 0)) {
    return [];
  }
  const sorted = [...levels].sort((left, right) => left - right);
  const speech = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  if (speech < 8) {
    // Near silence throughout: nothing to measure against.
    return [];
  }
  // Allow a steady fan or HVAC floor, but never classify more than
  // a fifth of the speech peak as quiet, even on a continuous monologue.
  const floor = sorted[Math.floor(sorted.length * 0.1)]!;
  const threshold = Math.max(2, speech * QUIET_SHARE, Math.min(floor * 1.4, speech * 0.2));
  const shortest = Math.ceil(QUIET_CUT_SECONDS * perSecond);
  const spans: Span[] = [];
  let from = -1;
  for (let index = 0; index <= levels.length; index += 1) {
    const quiet = index < levels.length && levels[index]! < threshold;
    if (quiet && from === -1) {
      from = index;
    } else if (!quiet && from !== -1) {
      if (index - from >= shortest) {
        spans.push({ start: round3(from / perSecond), end: round3(index / perSecond) });
      }
      from = -1;
    }
  }
  return spans;
}

/**
 * The model's retake cuts, each widened over kept words just before it that
 * repeat the words just after it. A speaker who restarts a line says its
 * opening words again ("this report where, where you can rent…"), and a cut
 * that ends a word early leaves both in. The later words stay, as the take
 * the speaker finished.
 */
export function widenRetakes(transcript: Transcript, retakes: readonly RetakeCut[]): RetakeCut[] {
  const pieces = speechPieces(transcript.words);
  const dropped = withRetakes(fillerMask(pieces), retakes);
  const widened = [...retakes];
  for (const cut of retakes) {
    const before: number[] = [];
    for (
      let index = Math.floor(cut.from) - 1;
      index >= 0 && before.length < MAX_REPEAT_WORDS;
      index -= 1
    ) {
      if (!dropped[index]) {
        before.unshift(index);
      }
    }
    const after: number[] = [];
    for (
      let index = Math.floor(cut.to) + 1;
      index < pieces.length && after.length < MAX_REPEAT_WORDS;
      index += 1
    ) {
      if (!dropped[index]) {
        after.push(index);
      }
    }
    for (let count = Math.min(before.length, after.length); count >= 1; count -= 1) {
      const tail = before.slice(before.length - count);
      const head = after.slice(0, count);
      if (tail.every((index, at) => pieces[index]!.token === pieces[head[at]!]!.token)) {
        widened.push({ from: tail[0]!, to: tail.at(-1)!, note: "said again after the cut" });
        tail.forEach((index) => (dropped[index] = true));
        break;
      }
    }
  }
  return widened;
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
      const first = pieces[index]!;
      const end = index + phrase.length - 1;
      const last = pieces[end]!;
      // "I mean what I say", "what kind of car" and "do you know" carry meaning.
      // Only remove a parenthetical with evidence of a break on both sides.
      const before = pieces[index - 1];
      const after = pieces[end + 1];
      const begins =
        !before ||
        mask[index - 1] ||
        /[,;:—]$/u.test(before.display) ||
        first.start - before.end >= LIKE_PAUSE_SECONDS;
      const ends =
        after &&
        (mask[index - 1] ||
          /[,;:—]$/u.test(last.display) ||
          after.start - last.end >= LIKE_PAUSE_SECONDS);
      if (!begins || !ends) continue;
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
    if (gaps.length === 2 && gaps.every((gap) => gap >= LIKE_PAUSE_SECONDS)) {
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
  rhythm: Rhythm | null,
  quiet: readonly Span[] | undefined,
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
    const previous = previousPiece;
    previousPiece = piece;
    let start = Math.max(0, piece.start - (rhythm ? rhythm.lead : LEAD_PAD_SECONDS));
    let end = Math.min(durationSeconds, piece.end + (rhythm ? rhythm.tail : TAIL_PAD_SECONDS));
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
    const threshold = rhythm ? rhythm.threshold : AIR_GAP_SECONDS;
    if (rhythm && last && previous && gap > threshold && !crossesFiller) {
      const tail = /[.!?…。！？।]["’”']?$/u.test(previous.display)
        ? rhythm.sentence - rhythm.lead
        : rhythm.tail;
      // With audio, only remove a confirmed quiet interval. Keep any energy
      // extending past the transcript's estimate of the end of a word.
      if (quiet) {
        const pause = quiet.find(
          (q) => Math.min(piece.start, q.end) - Math.max(previousWordEnd, q.start) >= threshold,
        );
        if (!pause) {
          last.end = Math.max(last.end, end);
          previousWordEnd = Math.max(previousWordEnd, piece.end);
          continue;
        }
        last.end = Math.max(last.end, Math.max(previousWordEnd, pause.start) + tail);
        start = Math.min(start, pause.end - rhythm.lead);
      } else {
        last.end = Math.max(last.end, previousWordEnd + tail);
      }
    }
    if (last && (gap <= threshold || last.end >= start) && !crossesFiller) {
      last.end = Math.max(last.end, end);
    } else {
      kept.push({ start, end });
    }
    previousWordEnd = Math.max(previousWordEnd, piece.end);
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
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter((token) => token.length > 0);
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}
