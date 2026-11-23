// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { ProjectDocument } from "@invook/schema";
import type { ActivityItem } from "./session.js";

export const previewMessageVersion = 1;

export type PreviewCommand =
  | { readonly type: "invook"; readonly version: 1; readonly command: "play" }
  | { readonly type: "invook"; readonly version: 1; readonly command: "pause" }
  | {
      readonly type: "invook";
      readonly version: 1;
      readonly command: "seek";
      readonly frame: number;
    }
  | {
      readonly type: "invook";
      readonly version: 1;
      readonly command: "volume";
      readonly volume: number;
    };

export type PreviewNotice =
  | { readonly type: "invook"; readonly version: 1; readonly event: "ready" }
  | {
      readonly type: "invook";
      readonly version: 1;
      readonly event: "time";
      readonly frame: number;
      readonly seconds: number;
      readonly durationFrames: number;
      readonly playing: boolean;
    }
  | {
      readonly type: "invook";
      readonly version: 1;
      readonly event: "document";
      readonly document: ProjectDocument;
      readonly activity: readonly ActivityItem[];
      readonly downloadUrl: string | null;
    }
  | {
      readonly type: "invook";
      readonly version: 1;
      readonly event: "error";
      readonly message: string;
    };

export function isPreviewCommand(value: unknown): value is PreviewCommand {
  if (!isEnvelope(value) || !("command" in value)) {
    return false;
  }
  const command = value.command;
  if (command === "play" || command === "pause") {
    return true;
  }
  if (command === "seek") {
    return "frame" in value && Number.isInteger(value.frame) && (value.frame as number) >= 0;
  }
  if (command === "volume") {
    return (
      "volume" in value &&
      typeof value.volume === "number" &&
      value.volume >= 0 &&
      value.volume <= 1
    );
  }
  return false;
}

export function isPreviewNotice(value: unknown): value is PreviewNotice {
  if (!isEnvelope(value) || !("event" in value) || typeof value.event !== "string") {
    return false;
  }
  if (value.event === "ready") {
    return true;
  }
  if (value.event === "error") {
    return "message" in value && typeof value.message === "string";
  }
  if (value.event === "time") {
    return (
      "frame" in value &&
      Number.isInteger(value.frame) &&
      "seconds" in value &&
      typeof value.seconds === "number" &&
      "durationFrames" in value &&
      Number.isInteger(value.durationFrames) &&
      "playing" in value &&
      typeof value.playing === "boolean"
    );
  }
  if (value.event === "document") {
    return (
      "document" in value &&
      isDocument(value.document) &&
      "activity" in value &&
      Array.isArray(value.activity) &&
      "downloadUrl" in value &&
      (value.downloadUrl === null || typeof value.downloadUrl === "string")
    );
  }
  return false;
}

function isEnvelope(value: unknown): value is { type: string; version: number } {
  return (
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "invook" &&
    "version" in value &&
    value.version === previewMessageVersion
  );
}

function isDocument(value: unknown): value is ProjectDocument {
  return typeof value === "object" && value !== null && "tracks" in value && "settings" in value;
}
