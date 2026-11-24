// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { InvookError } from "./errors.js";

export type SpeechCut =
  | { readonly tool: "trim"; readonly start: number; readonly end: number }
  | { readonly tool: "drop_span"; readonly start: number; readonly end: number };

/** One spoken word and the seconds it occupies in the source. */
export type TranscriptWord = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
};

/** Words in order. Times are seconds from the start of the video. */
export type Transcript = {
  readonly words: readonly TranscriptWord[];
};

const speechCue = /\b(where i say|when i say|i say|the words|the phrase)\b/i;

/**
 * "cut the part where I say …" removes that spoken span.
 * "keep" or "cut where I say …" keeps it. A typed "cut 0:12 to 0:18" is handled elsewhere.
 */
export function speechStep(clause: string, transcript: Transcript): SpeechCut | null {
  if (!mentionsSpeech(clause)) {
    return null;
  }
  const phrase = readPhrase(clause);
  if (!phrase) {
    throw new InvookError(
      "E_VALIDATION",
      "Name the words to cut, for example: cut the part where I say we will circle back",
    );
  }
  const span = findSpokenSpan(transcript, phrase);
  if (!span) {
    throw new InvookError("E_VALIDATION", `Those words are not in the transcript: ${phrase}`);
  }
  if (/\b(drop|remove|cut out|cut the part)\b/i.test(clause)) {
    return { tool: "drop_span", start: span.start, end: span.end };
  }
  if (/\b(trim|keep|cut)\b/i.test(clause)) {
    return { tool: "trim", start: span.start, end: span.end };
  }
  return null;
}

export function mentionsSpeech(text: string): boolean {
  return speechCue.test(text);
}

export function findSpokenSpan(
  transcript: Transcript,
  phrase: string,
): { readonly start: number; readonly end: number } | null {
  const needle = tokens(phrase);
  if (needle.length === 0) {
    return null;
  }
  const haystack = flatten(transcript);
  for (let index = 0; index <= haystack.length - needle.length; index += 1) {
    const matches = needle.every((token, offset) => haystack[index + offset]?.text === token);
    if (!matches) {
      continue;
    }
    const first = haystack[index];
    const last = haystack[index + needle.length - 1];
    if (!first || !last || !(last.end > first.start)) {
      return null;
    }
    return { start: first.start, end: last.end };
  }
  return null;
}

function readPhrase(clause: string): string | null {
  const quoted = /(?:where i say|when i say|i say|the words|the phrase)\s+["“]([^"”]+)["”]/i.exec(
    clause,
  );
  if (quoted?.[1]?.trim()) {
    return quoted[1].trim();
  }
  const bare = /(?:where i say|when i say|i say)\s+(.+)$/i.exec(clause);
  const phrase = bare?.[1]?.trim();
  return phrase ? phrase : null;
}

type TimedToken = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
};

function flatten(transcript: Transcript): TimedToken[] {
  const tokensInOrder: TimedToken[] = [];
  for (const word of transcript.words) {
    for (const text of tokens(word.text)) {
      tokensInOrder.push({ text, start: word.start, end: word.end });
    }
  }
  return tokensInOrder;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9']+/i)
    .filter((token) => token.length > 0);
}
