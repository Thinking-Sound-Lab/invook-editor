// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createAnthropic, type AnthropicLanguageModelOptions } from "@ai-sdk/anthropic";
import { createDeepgram } from "@ai-sdk/deepgram";
import { createOpenAI, type OpenAILanguageModelResponsesOptions } from "@ai-sdk/openai";
import { Output, generateText, transcribe, type LanguageModel } from "ai";
import { z } from "zod";

/**
 * Word times and retakes for the editing tools, through the Vercel AI SDK. A
 * service is used only when its key is set; keys are read from the
 * environment and never logged.
 */

export const packageId = "@invook/ai-models" as const;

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
        return { words: toWords(result.words ?? result.segments) };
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
export type RetakeWord = {
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly filler: boolean;
};

/** Words to drop, as indexes into the words given, `from` to `to` inclusive. */
export type FoundRetake = { readonly from: number; readonly to: number; readonly note: string };

export type RetakeFinder = {
  /** `provider:model`, so a stored result says what made it. */
  readonly model: string;
  find(words: readonly RetakeWord[]): Promise<FoundRetake[]>;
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

/** Longest a model may take over one video's transcript. */
const RETAKE_TIMEOUT_MS = 120_000;
/** A gap this long starts a new line of the transcript the model reads. */
const LINE_PAUSE_SECONDS = 0.5;
/** A model that would remove more than this share of the spoken words is not trusted. */
const MOST_SPEECH = 0.6;

export const RETAKE_INSTRUCTIONS = `You edit talking-head videos. You get the transcript of one recording: one line per phrase, starting with its time, then every word as index:word. Words in {braces} are filler words that are cut already.

Find what a careful editor removes so the video plays as the speaker meant it:
- retake: a sentence or phrase the speaker said, then said again, often after a pause and sometimes with small changes. Keep the last complete, fluent delivery and remove the earlier attempts. If an earlier attempt is complete and clearly better than the later one, keep it and remove the later one instead.
- false_start: a sentence that starts, is abandoned, and starts again ("So the main thing, so the main idea is").
- stumble: a word or two fumbled and corrected at once ("the the", "we can, we could").
- aside: words about the recording itself ("let me say that again", "okay, one more time", "cut that") next to a retake.

Keep everything else:
- anything said only once, even when it is weak or off topic;
- repetition on purpose, for emphasis or rhythm ("never, never give up");
- a list, a callback, or a summary that repeats an earlier point on purpose.

Return inclusive word index ranges. A range covers a whole attempt, from its first word to its last, and never cuts a word of the take that stays. When nothing should go, return no cuts. When unsure, keep it.`;

const retakeSchema = z.object({
  cuts: z.array(
    z.object({
      from: z.number().int().describe("Index of the first word to remove."),
      to: z.number().int().describe("Index of the last word to remove, inclusive."),
      kind: z.enum(["retake", "false_start", "stumble", "aside"]),
      note: z.string().describe("Under twelve words on why, such as 'said again at 14.2s'."),
    }),
  ),
});

/**
 * Claude when ANTHROPIC_API_KEY is set, else GPT when OPENAI_API_KEY is set,
 * else null. INVOOK_EDIT_MODEL picks another model as `provider:model`, or
 * turns retakes off with `off`.
 */
export function retakeFinderFromEnv(env: Env): RetakeFinder | null {
  const chosen = chooseEditModel(env);
  if (!chosen) {
    return null;
  }
  const { provider, name, apiKey } = chosen;
  const model: LanguageModel =
    provider === "anthropic" ? createAnthropic({ apiKey })(name) : createOpenAI({ apiKey })(name);
  // Low effort: the task is reading, not solving, and the editor waits on it.
  const providerOptions =
    provider === "anthropic"
      ? { anthropic: { effort: "low" } satisfies AnthropicLanguageModelOptions }
      : { openai: { reasoningEffort: "low" } satisfies OpenAILanguageModelResponsesOptions };
  return {
    model: `${provider}:${name}`,
    async find(words) {
      if (words.filter((word) => !word.filler).length < 4) {
        return [];
      }
      const { output } = await generateText({
        model,
        instructions: RETAKE_INSTRUCTIONS,
        prompt: retakePrompt(words),
        output: Output.object({ schema: retakeSchema }),
        providerOptions,
        timeout: RETAKE_TIMEOUT_MS,
      });
      return acceptRetakes(output.cuts, words);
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

/** The transcript as the model reads it: a line per phrase, each word with its index. */
export function retakePrompt(words: readonly RetakeWord[]): string {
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
  return `Transcript:\n${lines.join("\n")}`;
}

/**
 * Keep the model's ranges that make sense: inside the transcript, in order,
 * merged where they touch. Throws when they would remove most of the speech.
 */
export function acceptRetakes(
  cuts: readonly { readonly from: number; readonly to: number; readonly note: string }[],
  words: readonly RetakeWord[],
): FoundRetake[] {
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
  const spoken = words.filter((word) => !word.filler).length;
  const removed = merged.reduce(
    (total, range) =>
      total + words.slice(range.from, range.to + 1).filter((word) => !word.filler).length,
    0,
  );
  if (spoken > 0 && removed / spoken > MOST_SPEECH) {
    throw new Error("the model wanted to cut most of the speech, so its retakes were not used");
  }
  return merged;
}
