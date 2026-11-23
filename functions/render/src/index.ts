// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { writeFile } from "node:fs/promises";
import {
  renderStill,
  renderVideo,
  type RenderOptions,
  type StillResult,
  type VideoResult,
} from "@invook/renderer";

export const packageId = "@invook/function-render" as const;

export const dependsOn = ["@invook/renderer"] as const;

export class RenderFunctionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "RenderFunctionError";
    this.code = code;
  }
}

export type StillEvent = { kind: "still"; frame: number; outputPath?: string } & RenderOptions;
export type VideoEvent = { kind: "video"; outputPath: string } & RenderOptions;
export type AudioEvent = { kind: "audio"; outputPath: string } & RenderOptions;
export type DeferredEvent = { kind: "chunk" | "assemble" };

export type RenderEvent = StillEvent | VideoEvent | AudioEvent | DeferredEvent;

export async function renderStillHandler(
  event: StillEvent,
): Promise<StillResult & { outputPath?: string }> {
  const result = await renderStill(event);
  if (event.outputPath) await writeFile(event.outputPath, result.png);
  return event.outputPath ? { ...result, outputPath: event.outputPath } : result;
}

export async function renderVideoHandler(event: VideoEvent): Promise<VideoResult> {
  return renderVideo(event);
}

export async function renderAudioHandler(event: AudioEvent): Promise<VideoResult> {
  return renderVideo(event);
}

export async function handler(
  event: RenderEvent | { kind: string } | undefined,
  context?: unknown,
): Promise<unknown> {
  void context;
  if (!event || typeof event !== "object" || !("kind" in event)) {
    throw new RenderFunctionError("E_EVENT", "A render event needs a kind.");
  }
  if (event.kind === "still") return renderStillHandler(event as StillEvent);
  if (event.kind === "video") return renderVideoHandler(event as VideoEvent);
  if (event.kind === "audio") {
    if (
      !("outputPath" in event) ||
      typeof event.outputPath !== "string" ||
      !("document" in event)
    ) {
      throw new RenderFunctionError(
        "E_EVENT",
        "Audio mixdown needs an outputPath and a project document.",
      );
    }
    return renderAudioHandler(event as AudioEvent);
  }
  throw new RenderFunctionError(
    "E_NOT_IN_MILESTONE",
    "Chunked rendering and assemble arrive in Milestone 5.",
  );
}
