// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { ProjectDocument } from "@invook/schema";

export interface SceneFileContent {
  readonly path: string;
  readonly content: string;
}

export interface StillRequest {
  readonly document: ProjectDocument;
  readonly frame: number;
  readonly width: number;
  readonly scenes: readonly { readonly id: string; readonly files: readonly SceneFileContent[] }[];
}

export interface StillResult {
  readonly contentType: "image/png";
  readonly bytes: Uint8Array;
}

export interface ChunkRequest {
  readonly renderId: string;
  readonly index: number;
  readonly frameStart: number;
  readonly frameEnd: number;
  readonly document?: ProjectDocument;
  readonly width?: number;
  readonly scenes?: readonly { readonly id: string; readonly files: readonly SceneFileContent[] }[];
}

export interface ChunkResult {
  readonly key: string;
  readonly byteLength: number;
  readonly bytes?: Uint8Array;
}

export interface AudioRequest {
  readonly renderId: string;
}

export interface AudioResult {
  readonly key: string;
  readonly byteLength: number;
}

export interface AssembleRequest {
  readonly renderId: string;
  readonly chunkKeys: readonly string[];
  readonly audioKey?: string;
}

export interface AssembleResult {
  readonly key: string;
  readonly contentType: string;
  readonly byteLength: number;
}

export interface RenderBackend {
  renderStill(input: StillRequest): Promise<StillResult>;
  renderChunk(input: ChunkRequest): Promise<ChunkResult>;
  mixAudio(input: AudioRequest): Promise<AudioResult>;
  assemble(input: AssembleRequest): Promise<AssembleResult>;
}
