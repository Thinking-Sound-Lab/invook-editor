// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { SpeechToken } from "@invook/core";

/** A gap between words at least this long starts a new phrase line. */
const PHRASE_GAP_SECONDS = 0.3;
/** Word-level detail is limited to this much source time per call. */
export const MAX_WORD_DETAIL_SECONDS = 180;

/**
 * Phrase lines, one per run of speech:
 *   [12.34-15.80] So today we're going to {um} talk about pricing
 *   (pause 1.20s)
 * Filler the first draft would remove is in braces.
 */
export function phraseLines(tokens: readonly SpeechToken[]): string[] {
  const lines: string[] = [];
  let phrase: SpeechToken[] = [];
  const flush = () => {
    const first = phrase[0];
    const last = phrase.at(-1);
    if (first && last) {
      lines.push(`[${fixed(first.start)}-${fixed(last.end)}] ${phrase.map(word).join(" ")}`);
    }
    phrase = [];
  };
  for (const token of tokens) {
    const previous = phrase.at(-1);
    if (previous && token.start - previous.end >= PHRASE_GAP_SECONDS) {
      flush();
      lines.push(`(pause ${fixed(token.start - previous.end)}s)`);
    }
    phrase.push(token);
  }
  flush();
  return lines;
}

/** One line per word: `12.34-12.51 So,` with filler marked `*`. */
export function wordLines(tokens: readonly SpeechToken[]): string[] {
  return tokens.map(
    (token) => `${fixed(token.start)}-${fixed(token.end)} ${token.text}${token.filler ? " *" : ""}`,
  );
}

export function tokensBetween(
  tokens: readonly SpeechToken[],
  from: number,
  to: number,
): SpeechToken[] {
  return tokens.filter((token) => token.end > from && token.start < to);
}

/** The words spoken inside a source range, for reading an edit back. */
export function spokenText(tokens: readonly SpeechToken[], from: number, to: number): string {
  return tokens
    .filter((token) => token.start >= from - 0.02 && token.end <= to + 0.02)
    .map(word)
    .join(" ");
}

/** Seconds as m:ss.s, the way people read a player. */
export function clock(value: number): string {
  const tenths = Math.max(0, Math.round(value * 10));
  const minutes = Math.floor(tenths / 600);
  const rest = (tenths % 600) / 10;
  return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
}

export function fixed(value: number): string {
  return value.toFixed(2);
}

function word(token: SpeechToken): string {
  return token.filler ? `{${token.text}}` : token.text;
}
