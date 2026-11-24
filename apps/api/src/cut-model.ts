// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { planCut, type CutPlanner, type CutStep, type Transcript } from "@invook/core";

const tools = [
  {
    type: "function",
    function: {
      name: "trim",
      description: "Keep the picture and sound from start to end. Times are seconds.",
      parameters: {
        type: "object",
        properties: {
          start: { type: "number" },
          end: { type: "number" },
        },
        required: ["start", "end"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "drop_span",
      description: "Remove the span from start to end and join the kept parts. Times are seconds.",
      parameters: {
        type: "object",
        properties: {
          start: { type: "number" },
          end: { type: "number" },
        },
        required: ["start", "end"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "export_cut",
      description: "Copy the latest cut into the library so it can be played and downloaded.",
      parameters: { type: "object", properties: {} },
    },
  },
] as const;

/**
 * Reads INVOOK_MODEL_API_KEY. When it is unset, the caller keeps the local stand-in.
 * The key is never invented and never written to a log.
 */
export function modelPlanFromEnv(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch,
): CutPlanner | null {
  const apiKey = env["INVOOK_MODEL_API_KEY"];
  if (!apiKey) {
    return null;
  }
  const baseUrl = env["INVOOK_MODEL_BASE_URL"] ?? "https://api.openai.com/v1";
  const model = env["INVOOK_MODEL"] ?? "gpt-4o-mini";
  return (message, transcript) =>
    planWithModel(message, { apiKey, baseUrl, model, fetch: fetchImpl, transcript });
}

function hasTranscript(transcript: Transcript | null | undefined): transcript is Transcript {
  return Boolean(transcript && transcript.words.length > 0);
}

export async function planWithModel(
  message: string,
  options: {
    readonly apiKey: string;
    readonly baseUrl: string;
    readonly model: string;
    readonly fetch: typeof fetch;
    readonly transcript?: Transcript | null;
  },
): Promise<readonly CutStep[]> {
  if (!hasTranscript(options.transcript)) {
    return planCut(message);
  }
  const url = new URL(
    "chat/completions",
    options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`,
  );
  const response = await options.fetch(url, {
    method: "POST",
    headers: {
      authorization: `Bearer ${options.apiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: options.model,
      messages: [
        {
          role: "system",
          content:
            "You edit one phone video. Call trim to keep a range, drop_span to remove a range and join the kept parts, then export_cut. Times are seconds. When spoken words are listed, take start and end from those times. Do not describe a timeline.",
        },
        { role: "user", content: editPrompt(message, options.transcript) },
      ],
      tools,
      tool_choice: "required",
    }),
  });
  if (!response.ok) {
    throw new Error("The model did not answer.");
  }
  const body = (await response.json()) as {
    choices?: { message?: { tool_calls?: ModelToolCall[] } }[];
  };
  const calls = body.choices?.[0]?.message?.tool_calls ?? [];
  const steps = calls.flatMap(stepFromCall);
  if (steps.length === 0) {
    throw new Error("The model did not call a cut tool.");
  }
  return steps;
}

function editPrompt(message: string, transcript: Transcript | null | undefined): string {
  if (!transcript || transcript.words.length === 0) {
    return message;
  }
  const lines = transcript.words.map(
    (word) => `[${word.start.toFixed(2)}-${word.end.toFixed(2)}] ${word.text}`,
  );
  return `${message}\n\nSpoken words:\n${lines.join("\n")}`;
}

type ModelToolCall = {
  function?: { name?: string; arguments?: unknown };
};

function stepFromCall(call: ModelToolCall): CutStep[] {
  const name = call.function?.name;
  const args = readArguments(call.function?.arguments);
  if (name === "export_cut") {
    return [{ tool: "export_cut" }];
  }
  const start = typeof args.start === "number" ? args.start : Number(args.start);
  const end = typeof args.end === "number" ? args.end : Number(args.end);
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return [];
  }
  if (name === "trim" || name === "drop_span") {
    return [{ tool: name, start, end }];
  }
  return [];
}

function readArguments(value: unknown): Record<string, unknown> {
  if (typeof value === "string") {
    const parsed = JSON.parse(value) as unknown;
    return isRecord(parsed) ? parsed : {};
  }
  return isRecord(value) ? value : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
