// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { AssetKind, FrameRate } from "@invook/schema";

export interface SequenceHint {
  readonly fps: number;
  readonly startNumber?: number;
}

export interface IngestRequest {
  readonly filename: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
  readonly sequence: SequenceHint | null;
}

export interface IngestArtifact {
  readonly role: "proxy" | "audio" | "frame";
  readonly name: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

export interface IngestResult {
  readonly kind: AssetKind;
  readonly durationFrames: number | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly hasAudio: boolean;
  readonly hasAlpha: boolean;
  readonly fps: FrameRate | null;
  readonly frameCount: number | null;
  readonly error: string | null;
  readonly artifacts?: readonly IngestArtifact[];
}

export interface FetchRequest {
  readonly url: string;
  readonly maxBytes: number;
}

export interface FetchResult {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly filename: string;
}

export interface MediaFunctions {
  ingest(input: IngestRequest): Promise<IngestResult>;
  fetchUrl(input: FetchRequest): Promise<FetchResult>;
}
