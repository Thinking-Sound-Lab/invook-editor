// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  extractSpeechWav,
  type CutTranscriber,
  type Transcript,
  type TranscriptWord,
} from "@invook/core";

/** OpenAI whisper-1 rejects a request larger than 25 MB. The wav is checked before the POST. */
export const WHISPER_REQUEST_BYTES = 25 * 1024 * 1024;
const TRANSCRIBE_TIMEOUT_MS = 10 * 60 * 1000;
const TRANSCRIBE_MAX_STDOUT = 8 * 1024 * 1024;

export type TranscribeSpawn = (
  binary: string,
  args: readonly string[],
) => Promise<{ code: number; stdout: string; stderr: string }>;

/**
 * Reads INVOOK_TRANSCRIBE_BIN and INVOOK_TRANSCRIBE_API_KEY.
 * When both are unset, the caller keeps a fixture or skips transcription.
 * No key is invented, and a missing key does not call the network.
 * A configured binary is used before the API.
 */
export function transcribeFromEnv(
  env: Record<string, string | undefined>,
  deps: {
    readonly fetch?: typeof fetch;
    readonly spawn?: TranscribeSpawn;
    readonly extractWav?: (bytes: Uint8Array) => Promise<Uint8Array>;
    readonly timeoutMs?: number;
    readonly maxStdoutBytes?: number;
  } = {},
): CutTranscriber | null {
  const binary = env["INVOOK_TRANSCRIBE_BIN"]?.trim();
  const apiKey = env["INVOOK_TRANSCRIBE_API_KEY"]?.trim();
  if (!binary && !apiKey) {
    return null;
  }
  const fetchImpl = deps.fetch ?? fetch;
  const timeoutMs = deps.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS;
  const maxStdoutBytes = deps.maxStdoutBytes ?? TRANSCRIBE_MAX_STDOUT;
  const spawnImpl =
    deps.spawn ??
    ((binary: string, args: readonly string[]) =>
      spawnTranscriber(binary, args, { timeoutMs, maxStdoutBytes }));
  const extract = deps.extractWav ?? ((bytes: Uint8Array) => extractSpeechWav(bytes, timeoutMs));
  const baseUrl = env["INVOOK_TRANSCRIBE_BASE_URL"] ?? "https://api.openai.com/v1";
  const model = env["INVOOK_TRANSCRIBE_MODEL"] ?? "whisper-1";
  const args = env["INVOOK_TRANSCRIBE_ARGS"];
  return async (input) => {
    const wav = await extract(input.bytes);
    if (binary) {
      return transcribeWithBinary(wav, {
        binary,
        spawn: spawnImpl,
        ...(args ? { args } : {}),
      });
    }
    return transcribeWithModel(wav, {
      apiKey: apiKey ?? "",
      baseUrl,
      model,
      fetch: fetchImpl,
      timeoutMs,
    });
  };
}

export async function transcribeWithModel(
  wav: Uint8Array,
  options: {
    readonly apiKey: string;
    readonly baseUrl: string;
    readonly model: string;
    readonly fetch: typeof fetch;
    readonly timeoutMs?: number;
  },
): Promise<Transcript> {
  if (wav.byteLength > WHISPER_REQUEST_BYTES) {
    throw new Error("This audio is over the 25 MB transcription limit.");
  }
  const url = new URL(
    "audio/transcriptions",
    options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`,
  );
  const form = new FormData();
  form.set("file", new Blob([Buffer.from(wav)], { type: "audio/wav" }), "speech.wav");
  form.set("model", options.model);
  form.set("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  let response: Response;
  try {
    response = await options.fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${options.apiKey}` },
      body: form,
      signal: AbortSignal.timeout(options.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS),
    });
  } catch (error) {
    if (isTimeout(error)) {
      throw new Error("The transcription model took too long.");
    }
    throw error;
  }
  if (!response.ok) {
    throw new Error("The transcription model did not answer.");
  }
  return transcriptFromJson(await response.json());
}

export async function transcribeWithBinary(
  wav: Uint8Array,
  options: {
    readonly binary: string;
    readonly args?: string;
    readonly spawn: TranscribeSpawn;
  },
): Promise<Transcript> {
  const directory = await mkdtemp(join(tmpdir(), "invook-transcribe-"));
  try {
    const wavPath = join(directory, "speech.wav");
    await writeFile(wavPath, wav);
    const args = binaryArgs(options.args, wavPath);
    const result = await options.spawn(options.binary, args);
    if (result.code !== 0) {
      throw new Error("The transcription program did not answer.");
    }
    return transcriptFromJson(JSON.parse(result.stdout) as unknown);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export function transcriptFromJson(value: unknown): Transcript {
  const words = readWords(isRecord(value) ? value : {});
  if (words.length === 0) {
    throw new Error("The transcription returned no words.");
  }
  return { words };
}

function binaryArgs(template: string | undefined, wavPath: string): string[] {
  if (!template?.trim()) {
    return [wavPath];
  }
  const args = template
    .trim()
    .split(/\s+/)
    .map((part) => (part === "{input}" ? wavPath : part));
  return args.includes(wavPath) ? args : [...args, wavPath];
}

function readWords(record: Record<string, unknown>): TranscriptWord[] {
  const direct = wordsOf(record["words"]);
  if (direct.length > 0) {
    return direct;
  }
  const segments = arrayOf(record["segments"]).flatMap((segment) =>
    isRecord(segment) ? wordsOf(segment["words"]) : [],
  );
  if (segments.length > 0) {
    return segments;
  }
  return arrayOf(record["transcription"]).flatMap((item) => {
    if (!isRecord(item)) {
      return [];
    }
    const tokens = wordsOf(item["tokens"]);
    if (tokens.length > 0) {
      return tokens;
    }
    const one = wordFrom(item);
    return one ? [one] : [];
  });
}

function wordsOf(value: unknown): TranscriptWord[] {
  return arrayOf(value).flatMap((item) => {
    const word = wordFrom(item);
    return word ? [word] : [];
  });
}

function wordFrom(value: unknown): TranscriptWord | null {
  if (!isRecord(value)) {
    return null;
  }
  const raw = typeof value["word"] === "string" ? value["word"] : value["text"];
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text) {
    return null;
  }
  const start = numberOrNull(value["start"]);
  const end = numberOrNull(value["end"]);
  if (start !== null && end !== null && end > start) {
    return { text, start, end };
  }
  const offsets = isRecord(value["offsets"]) ? value["offsets"] : null;
  const from = offsets ? numberOrNull(offsets["from"]) : null;
  const to = offsets ? numberOrNull(offsets["to"]) : null;
  if (from !== null && to !== null && to > from) {
    return { text, start: from / 1000, end: to / 1000 };
  }
  return null;
}

function arrayOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function numberOrNull(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function spawnTranscriber(
  binary: string,
  args: readonly string[],
  limits: { readonly timeoutMs: number; readonly maxStdoutBytes: number },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [...args], { stdio: ["ignore", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let received = 0;
    let timedOut = false;
    let overflow = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, limits.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      received += chunk.byteLength;
      if (received > limits.maxStdoutBytes) {
        overflow = true;
        clearTimeout(timer);
        child.kill();
        return;
      }
      stdout.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (overflow) {
        reject(new Error("The transcription program returned too much output."));
        return;
      }
      if (timedOut) {
        reject(new Error("The transcription program took too long."));
        return;
      }
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
  });
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
}
