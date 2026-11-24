// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import { dropCutSpan, exportCut, mediaPath, readCutVideo, trimCut } from "./cut.js";
import { mentionsSpeech, speechStep, type Transcript } from "./cut-words.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";

export type CutStep =
  | { readonly tool: "trim"; readonly start: number; readonly end: number }
  | { readonly tool: "drop_span"; readonly start: number; readonly end: number }
  | { readonly tool: "export_cut" };

export type CutToolResult = {
  readonly assetId: string;
  readonly durationSeconds: number;
  readonly filename: string;
};

export type CutHarnessResult = CutToolResult & {
  readonly reply: string;
  readonly mediaPath: string;
  readonly steps: readonly CutStep[];
  readonly transcript: Transcript | null;
};

/** Turns video bytes into words with times. The app supplies the binary or the model. */
export type CutTranscriber = (input: {
  readonly bytes: Uint8Array;
  readonly contentType: string;
}) => Promise<Transcript>;

export type CutPlanner = (
  message: string,
  transcript: Transcript | null,
) => Promise<readonly CutStep[]>;

/**
 * Turns a plain instruction into tool calls.
 * "cut 0:12 to 0:18" keeps that span. "drop 0:12 to 0:18" removes it and joins the rest.
 * When a transcript is present, "cut the part where I say …" removes that spoken span.
 * Export always follows so the result can be played and downloaded.
 */
export function planCut(message: string, transcript?: Transcript | null): CutStep[] {
  const clauses = message
    .split(/\b(?:then|and then|and)\b/i)
    .map((clause) => clause.trim())
    .filter((clause) => clause.length > 0);
  const steps: CutStep[] = [];
  for (const clause of clauses) {
    const timed = stepFromTimes(clause);
    if (timed) {
      steps.push(timed);
      continue;
    }
    if (transcript) {
      const spoken = speechStep(clause, transcript);
      if (spoken) {
        steps.push(spoken);
      }
    }
  }
  if (steps.length === 0) {
    if (mentionsSpeech(message) && !transcript) {
      throw new InvookError(
        "E_VALIDATION",
        "No transcript is available, so name a time range such as cut 0:12 to 0:18.",
      );
    }
    throw new InvookError("E_VALIDATION", "Say which span to cut, for example: cut 0:12 to 0:18");
  }
  return ensureExport(steps);
}

function stepFromTimes(clause: string): CutStep | null {
  const times = readTimes(clause);
  if (times.length < 2) {
    return null;
  }
  const start = times[0] ?? 0;
  const end = times[1] ?? 0;
  if (/\b(drop|remove|cut out)\b/i.test(clause)) {
    return { tool: "drop_span", start, end };
  }
  if (/\b(trim|keep|cut)\b/i.test(clause)) {
    return { tool: "trim", start, end };
  }
  return null;
}

export function ensureExport(steps: readonly CutStep[]): CutStep[] {
  const copy = [...steps];
  if (copy.at(-1)?.tool !== "export_cut") {
    copy.push({ tool: "export_cut" });
  }
  return copy;
}

export async function applyCutPlan(
  steps: readonly CutStep[],
  assetId: string,
  run: (step: CutStep, assetId: string) => Promise<CutToolResult>,
): Promise<CutHarnessResult> {
  const planned = ensureExport(steps);
  let current = assetId;
  let last: CutToolResult | null = null;
  for (const step of planned) {
    last = await run(step, current);
    current = last.assetId;
  }
  if (!last) {
    throw new InvookError("E_VALIDATION", "Say which span to cut, for example: cut 0:12 to 0:18");
  }
  return {
    ...last,
    mediaPath: mediaPath(last.assetId),
    reply: describeCut(planned, last.durationSeconds),
    steps: planned,
    transcript: null,
  };
}

export async function runCutHarness(
  platform: Platform,
  principal: Principal,
  input: {
    readonly assetId: string;
    readonly message: string;
    readonly plan?: CutPlanner;
    readonly transcript?: Transcript | null;
    readonly transcribe?: CutTranscriber | null;
  },
): Promise<CutHarnessResult> {
  const transcript = await resolveTranscript(platform, principal, input);
  const propose =
    input.plan ?? (async (message: string, words: Transcript | null) => planCut(message, words));
  const steps = ensureExport(await plannedSteps(propose, input.message, transcript));
  const applied = await applyCutPlan(steps, input.assetId, (step, assetId) =>
    executeCut(platform, principal, step, assetId),
  );
  return { ...applied, transcript };
}

async function resolveTranscript(
  platform: Platform,
  principal: Principal,
  input: {
    readonly assetId: string;
    readonly transcript?: Transcript | null;
    readonly transcribe?: CutTranscriber | null;
  },
): Promise<Transcript | null> {
  if (input.transcript !== undefined) {
    return input.transcript;
  }
  const transcribe = input.transcribe;
  if (!transcribe) {
    return null;
  }
  const source = await readCutVideo(platform, principal, input.assetId);
  return asCutError(() => transcribe({ bytes: source.bytes, contentType: source.contentType }));
}

async function plannedSteps(
  propose: CutPlanner,
  message: string,
  transcript: Transcript | null,
): Promise<readonly CutStep[]> {
  return asCutError(() => propose(message, transcript));
}

async function asCutError<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof InvookError) {
      throw error;
    }
    throw new InvookError(
      "E_VALIDATION",
      error instanceof Error ? error.message : "The cut could not be planned.",
    );
  }
}

async function executeCut(
  platform: Platform,
  principal: Principal,
  step: CutStep,
  assetId: string,
): Promise<CutToolResult> {
  if (step.tool === "trim") {
    return trimCut(platform, principal, { assetId, start: step.start, end: step.end });
  }
  if (step.tool === "drop_span") {
    return dropCutSpan(platform, principal, { assetId, start: step.start, end: step.end });
  }
  const exported = await exportCut(platform, principal, { assetId });
  return {
    assetId: exported.assetId,
    durationSeconds: exported.durationSeconds,
    filename: exported.filename,
  };
}

function describeCut(steps: readonly CutStep[], durationSeconds: number): string {
  const sentences = steps.flatMap((step) => {
    if (step.tool === "trim") {
      return [`Kept ${clock(step.start)} to ${clock(step.end)}.`];
    }
    if (step.tool === "drop_span") {
      return [`Removed ${clock(step.start)} to ${clock(step.end)} and joined the kept parts.`];
    }
    return [];
  });
  return `${sentences.join(" ")} The cut is ${durationSeconds.toFixed(1)} seconds.`;
}

function clock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${rest.toString().padStart(2, "0")}`;
}

function readTimes(text: string): number[] {
  const times: number[] = [];
  const pattern =
    /\b(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)|\b(\d+):(\d{1,2}(?:\.\d+)?)|\b(\d+(?:\.\d+)?)\b/g;
  for (const match of text.matchAll(pattern)) {
    if (match[1] !== undefined && match[2] !== undefined && match[3] !== undefined) {
      times.push(Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]));
    } else if (match[4] !== undefined && match[5] !== undefined) {
      times.push(Number(match[4]) * 60 + Number(match[5]));
    } else if (match[6] !== undefined) {
      times.push(Number(match[6]));
    }
  }
  return times;
}
