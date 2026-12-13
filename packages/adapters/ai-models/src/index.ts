// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createAnthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { createDeepgram } from "@ai-sdk/deepgram";
import { createOpenAI, type OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import { Output, generateText, transcribe, type LanguageModel } from "ai";
import { z } from "zod";

/**
 * Word times, and a language model that reads them as an editor would, for
 * the editing tools, through the Vercel AI SDK. A service is used only when
 * its key is set; keys are read from the environment and never logged.
 */

type Env = Readonly<Record<string, string | undefined>>;

export type TranscriptWords = {
  readonly words: readonly {
    readonly text: string;
    readonly start: number;
    readonly end: number;
  }[];
};

export type SpeechService = {
  readonly name: "deepgram" | "openai";
  /** Word times for 16 kHz mono wav audio. */
  transcribe(wav: Uint8Array): Promise<TranscriptWords>;
};

// Deepgram's batch SDK segments contain the unpunctuated word. Read the
// timestamp and punctuated spelling together so sentence pauses survive.
const deepgramAlternative = z.object({
  words: z.array(
    z.object({
      punctuated_word: z.string().trim().min(1),
      start: z.number(),
      end: z.number(),
    }),
  ),
});
const deepgramResponse = z.object({
  body: z.object({
    results: z.object({
      channels: z.array(z.object({ alternatives: z.array(deepgramAlternative).min(1) })).min(1),
    }),
  }),
});

/** OpenAI recommends a prompt written with fillers so whisper keeps them. */
const WHISPER_FILLER_PROMPT =
  "Umm, let me think like, hmm... Okay, here's what I'm, like, thinking.";

/**
 * Deepgram when its key is set (asked to keep filler words), else OpenAI's
 * whisper-1 with word timestamps. Null when neither key is set.
 */
export function speechServiceFromEnv(env: Env): SpeechService | null {
  const deepgramKey = key(env, "DEEPGRAM_API_KEY");
  if (deepgramKey) {
    const deepgram = createDeepgram({ apiKey: deepgramKey });
    return {
      name: "deepgram",
      async transcribe(wav) {
        const result = await transcribe({
          model: deepgram.transcription("nova-3"),
          audio: wav,
          providerOptions: { deepgram: { fillerWords: true, punctuate: true } },
        });
        const response = deepgramResponse.safeParse(result.responses[0]);
        if (!response.success) throw new Error("Deepgram did not return punctuated word timings.");
        const { words } = response.data.body.results.channels[0]!.alternatives[0]!;
        return {
          words: words.map(({ punctuated_word, start, end }) => ({
            text: punctuated_word,
            start,
            end,
          })),
        };
      },
    };
  }
  const openaiKey = key(env, "OPENAI_API_KEY");
  if (openaiKey) {
    const openai = createOpenAI({ apiKey: openaiKey });
    return {
      name: "openai",
      async transcribe(wav) {
        const result = await transcribe({
          model: openai.transcription("whisper-1"),
          audio: wav,
          timestampGranularities: ["word"],
          providerOptions: { openai: { prompt: WHISPER_FILLER_PROMPT } },
        });
        return { words: toWords(result.words ?? result.segments) };
      },
    };
  }
  return null;
}

function toWords(
  items: readonly {
    readonly text: string;
    readonly startSecond: number;
    readonly endSecond: number;
  }[],
): TranscriptWords["words"] {
  return items
    .filter((item) => item.text.trim().length > 0 && item.endSecond >= item.startSecond)
    .map((item) => ({ text: item.text.trim(), start: item.startSecond, end: item.endSecond }));
}

function key(env: Env, name: string): string | undefined {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

/** One spoken word as the rough cut reads it, marked when it is filler. */
export type StoryWord = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
};

/** One recording made for the video, such as `s1`, with its words in time order. */
export type StoryRecording = { readonly id: string; readonly words: readonly StoryWord[] };

/** Words to drop from one recording, as indexes into its words, `from` to `to` inclusive. */
export type FoundCut = { readonly from: number; readonly to: number; readonly note: string };

/** What the model made of the recordings: what they say, what to cut, and the order to play. */
export type FoundStory = {
  /** What the video tells the viewer, in a sentence or two. */
  readonly summary: string;
  /** What was moved and why, or that the recorded order stays. */
  readonly changes: string;
  /** Words to drop, by recording. */
  readonly cuts: Readonly<Record<string, readonly FoundCut[]>>;
  /** Where each piece starts, in playing order: a recording and the index of a word in it. */
  readonly order: readonly { readonly sourceId: string; readonly word: number }[];
};

export type StoryReader = {
  /** `provider:model`, so a stored result says what made it. */
  readonly model: string;
  read(recordings: readonly StoryRecording[]): Promise<FoundStory>;
};

/** The model each provider uses unless INVOOK_EDIT_MODEL names another. */
export const DEFAULT_EDIT_MODELS = {
  anthropic: "claude-sonnet-5-5",
  openai: "gpt-6.2-sol",
} as const;

type Provider = keyof typeof DEFAULT_EDIT_MODELS;

const PROVIDER_KEYS: Record<Provider, string> = {
  anthropic: "ANTHROPIC_API_KEY",
  openai: "OPENAI_API_KEY",
};

/** Longest a model may take over the recordings for one video. */
const STORY_TIMEOUT_MS = 180_000;
/** Room for the thinking, the cuts and an order of several hundred lines. */
const STORY_MAX_OUTPUT_TOKENS = 32_000;
/** A gap this long starts a new line of the transcript the model reads. */
const LINE_PAUSE_SECONDS = 0.5;
/** An edit that keeps less than this share of the longest recording's words is not trusted. */
const LEAST_KEPT = 0.4;
/**
 * A retake repeats words that are still said in what is kept. An edit that
 * removes more than this share of the spoken words (or SAID_ONCE_SLACK words,
 * whichever is more) that are said nowhere in what is kept is cutting speech
 * the speaker meant, and is not trusted.
 */
const MOST_SAID_ONCE = 0.15;
/** Words said once that any edit may remove: an aside, a false start, rephrased words. */
const SAID_ONCE_SLACK = 12;

export const STORY_INSTRUCTIONS = `You edit talking-head videos. You get the transcripts of every recording made for one video, in the order they were recorded: s1, then s2, and so on. A recording has one line per phrase: the time the line starts, then each word as index:word. Indexes count from 0 in each recording. Words in {braces} are filler words that are cut already.

First, understand what the speaker is telling the viewer: the point of the video, and the steps that lead to it.

Then edit it as a careful editor would.

1. Cut what the speaker would not keep:
- retake: a sentence or passage said and then said again, in the same recording or in another one, sometimes with small changes. Keep the last complete, fluent delivery and cut the others. If an earlier one is complete and clearly better, keep it and cut the later one instead.
- false_start: a sentence that starts, is abandoned, and starts again ("So the main thing, so the main idea is").
- stumble: a word or two fumbled and corrected at once ("the the", "we can, we could").
- aside: words about the recording itself ("let me say that again", "okay, one more time", "cut that").
For a correction, retain the corrected value and the subject and verb it needs. For "launched in 2023, sorry, 2024" remove only "2023, sorry". Never remove a negation, unit or condition that changes the claim. Preserve deliberate emphasis ("very, very"), meaningful uses of "like" and bilingual repetitions that translate a term. Check that the words immediately before and after each proposed cut form a natural sentence.
Keep everything else, even when it is weak or off topic: anything said once, repetition on purpose ("never, never give up"), and a list, callback or summary that repeats a point on purpose.

2. Put what is left in the order that makes the most sense to a viewer. Usually that is the order it was said, so keep it unless there is a clear reason to move something:
- the recordings were made out of order, such as an introduction recorded last;
- a hook, question or promise that should open the video was said later;
- a point depends on something that is only explained after it;
- a closing line or call to action was said before the end.
Move whole lines, and keep the lines of one sentence together.

Return:
- summary: what the video tells the viewer, in one or two sentences.
- cuts: inclusive word ranges in one recording. A range covers a whole attempt, from its first word to its last, and never cuts a word of the take that stays.
- order: every line that still has words to keep, each once, in the order they should play, as its recording and the index of its first word. Leave out lines that are cut completely.
- changes: one sentence on what you moved and why, or "Kept the recorded order."
When unsure, keep the words and keep the recorded order.`;

const storySchema = z.object({
  summary: z.string().describe("What the video tells the viewer, in one or two sentences."),
  cuts: z.array(
    z.object({
      recording: z.string().describe("The recording the words are in, such as s1."),
      from: z.number().int().describe("Index of the first word to remove."),
      to: z.number().int().describe("Index of the last word to remove, inclusive."),
      kind: z.enum(["retake", "false_start", "stumble", "aside"]),
      note: z
        .string()
        .describe(
          "Under twelve words on why, such as 'said again at 14.2s' or 'better take in s2'.",
        ),
    }),
  ),
  order: z.array(
    z.object({
      recording: z.string().describe("The recording the line is in, such as s1."),
      start: z.number().int().describe("Index of the line's first word."),
    }),
  ),
  changes: z
    .string()
    .describe("One sentence on what was moved and why, or 'Kept the recorded order.'"),
});

type StoryOutput = z.infer<typeof storySchema>;

/** What a reader returns when there is too little speech to edit. */
const NOTHING_TO_READ: FoundStory = {
  summary: "",
  changes: "Kept the recorded order.",
  cuts: {},
  order: [],
};

/**
 * Claude when ANTHROPIC_API_KEY is set, else GPT when OPENAI_API_KEY is set,
 * else null. INVOOK_EDIT_MODEL picks another model as `provider:model`, or
 * turns the reading off with `off`.
 */
export function storyReaderFromEnv(env: Env): StoryReader | null {
  const chosen = chooseEditModel(env);
  if (!chosen) {
    return null;
  }
  const { provider, name, apiKey } = chosen;
  const model: LanguageModel =
    provider === "anthropic" ? createAnthropic({ apiKey })(name) : createOpenAI({ apiKey })(name);
  // Medium effort: following an argument across takes is more than spotting a
  // repeated line, and the editor still waits on the answer.
  const providerOptions =
    provider === "anthropic"
      ? { anthropic: { effort: "medium" } satisfies AnthropicLanguageModelOptions }
      : { openai: { reasoningEffort: "medium" } satisfies OpenAILanguageModelResponsesOptions };
  return {
    model: `${provider}:${name}`,
    async read(recordings) {
      if (spokenCount(recordings.flatMap((recording) => recording.words)) < 4) {
        return NOTHING_TO_READ;
      }
      const { output } = await generateText({
        model,
        instructions: STORY_INSTRUCTIONS,
        prompt: storyPrompt(recordings),
        output: Output.object({ schema: storySchema }),
        providerOptions,
        maxOutputTokens: STORY_MAX_OUTPUT_TOKENS,
        timeout: STORY_TIMEOUT_MS,
      });
      return acceptStory(output, recordings);
    },
  };
}

function chooseEditModel(
  env: Env,
): { readonly provider: Provider; readonly name: string; readonly apiKey: string } | null {
  const asked = env["INVOOK_EDIT_MODEL"]?.trim();
  if (asked === "off") {
    return null;
  }
  if (asked) {
    const [provider, ...rest] = asked.split(":");
    const name = rest.join(":");
    if ((provider === "anthropic" || provider === "openai") && name) {
      const apiKey = key(env, PROVIDER_KEYS[provider]);
      return apiKey ? { provider, name, apiKey } : null;
    }
    return null;
  }
  for (const provider of ["anthropic", "openai"] as const) {
    const apiKey = key(env, PROVIDER_KEYS[provider]);
    if (apiKey) {
      return { provider, name: DEFAULT_EDIT_MODELS[provider], apiKey };
    }
  }
  return null;
}

/** The recordings as the model reads them: each a line per phrase, every word with its index. */
export function storyPrompt(recordings: readonly StoryRecording[]): string {
  return recordings
    .map((recording) => `Recording ${recording.id}:\n${transcriptLines(recording.words)}`)
    .join("\n\n");
}

function transcriptLines(words: readonly StoryWord[]): string {
  if (words.length === 0) {
    return "(no speech)";
  }
  const lines: string[] = [];
  let line: string[] = [];
  let lineStart = 0;
  words.forEach((word, index) => {
    const previous = words[index - 1];
    const breaks =
      previous !== undefined &&
      (word.start - previous.end >= LINE_PAUSE_SECONDS || /[.?!]$/.test(previous.text));
    if (breaks && line.length > 0) {
      lines.push(`${lineStart.toFixed(1)}s ${line.join(" ")}`);
      line = [];
    }
    if (line.length === 0) {
      lineStart = word.start;
    }
    line.push(`${index}:${word.filler ? `{${word.text}}` : word.text}`);
  });
  if (line.length > 0) {
    lines.push(`${lineStart.toFixed(1)}s ${line.join(" ")}`);
  }
  return lines.join("\n");
}

/**
 * Keep the parts of the model's edit that make sense: cuts inside their
 * recording, in order and merged where they touch, and order entries that
 * point at a word. Throws when the edit cuts too much: when it would keep less
 * than LEAST_KEPT of the longest recording's words (several takes of one
 * script lose most of their words, but never more than one take's worth), or
 * when it removes many words that are said nowhere in what is kept, which
 * retakes never do.
 */
export function acceptStory(
  output: StoryOutput,
  recordings: readonly StoryRecording[],
): FoundStory {
  const cuts: Record<string, FoundCut[]> = {};
  const removedWords: string[] = [];
  const keptWords = new Set<string>();
  let spoken = 0;
  let kept = 0;
  let longest = 0;
  for (const recording of recordings) {
    const own = acceptCuts(
      output.cuts.filter((cut) => cut.recording.trim() === recording.id),
      recording.words,
    );
    cuts[recording.id] = own;
    recording.words.forEach((word, index) => {
      if (word.filler) {
        return;
      }
      const removed = own.some((cut) => index >= cut.from && index <= cut.to);
      for (const token of wordTokens(word.text)) {
        if (removed) {
          removedWords.push(token);
        } else {
          keptWords.add(token);
        }
      }
      if (!removed) {
        kept += 1;
      }
    });
    const count = spokenCount(recording.words);
    spoken += count;
    longest = Math.max(longest, count);
  }
  if (longest > 0 && kept < longest * LEAST_KEPT) {
    throw new Error("the model wanted to cut most of the speech, so its edit was not used");
  }
  const saidOnce = removedWords.filter((token) => !keptWords.has(token)).length;
  if (saidOnce > Math.max(SAID_ONCE_SLACK, spoken * MOST_SAID_ONCE)) {
    throw new Error(
      "the model wanted to cut speech that is not said again anywhere, so its edit was not used",
    );
  }
  const order = output.order.flatMap((entry) => {
    const recording = recordings.find((item) => item.id === entry.recording.trim());
    return recording && entry.start >= 0 && entry.start < recording.words.length
      ? [{ sourceId: recording.id, word: entry.start }]
      : [];
  });
  return {
    summary: oneLine(output.summary, 600),
    changes: oneLine(output.changes, 300),
    cuts,
    order,
  };
}

/** The model's text on one line, so it reads as one line of a tool's reply. */
function oneLine(text: string, limit: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, limit);
}

/** A word as compared across takes: lower case, letters and digits only. */
function wordTokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}']+/u)
    .filter((token) => token.length > 0);
}

/** Ranges inside the recording, in order, merged where they touch. */
function acceptCuts(
  cuts: readonly { readonly from: number; readonly to: number; readonly note: string }[],
  words: readonly StoryWord[],
): FoundCut[] {
  const last = words.length - 1;
  const ranges = cuts
    .map((cut) => ({
      from: Math.max(0, Math.min(cut.from, cut.to)),
      to: Math.min(last, Math.max(cut.from, cut.to)),
      note: cut.note.trim().slice(0, 120),
    }))
    .filter((cut) => cut.from <= last && cut.to >= 0 && cut.from <= cut.to)
    .sort((left, right) => left.from - right.from);
  const merged: { from: number; to: number; note: string }[] = [];
  for (const range of ranges) {
    const previous = merged.at(-1);
    if (previous && range.from <= previous.to + 1) {
      previous.to = Math.max(previous.to, range.to);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function spokenCount(words: readonly StoryWord[]): number {
  return words.filter((word) => !word.filler).length;
}
