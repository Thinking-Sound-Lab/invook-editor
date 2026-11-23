// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  ApiKeyRepo,
  AssetRepo,
  BlobStore,
  GrantRepo,
  MediaFunctions,
  PairingRepo,
  ProjectRepo,
  RealtimeBus,
  RenderBackend,
  RenderRepo,
  ShareRepo,
  UserRepo,
  WorkflowEngine,
} from "@invook/ports";

export interface Platform {
  readonly projects: ProjectRepo;
  readonly assets: AssetRepo;
  readonly renders: RenderRepo;
  readonly grants: GrantRepo;
  readonly apiKeys: ApiKeyRepo;
  readonly pairing: PairingRepo;
  readonly shares: ShareRepo;
  readonly users: UserRepo;
  readonly blobs: BlobStore;
  readonly workflows: WorkflowEngine;
  readonly render: RenderBackend;
  readonly media: MediaFunctions;
  readonly realtime: RealtimeBus;
  now(): string;
  newId(prefix: string): string;
  readonly appOrigin: string;
  /** Page that opens a preview link. Falls back to `appOrigin` when unset. */
  readonly previewPageOrigin?: string;
  readonly renderEngine: "chromium" | "schematic-stand-in" | "docker" | "lambda";
  describeUpload(input: {
    readonly assetId: string;
    readonly key: string;
    readonly contentType: string;
  }): Promise<{ readonly uploadUrl: string; readonly expiresAt: string }>;
}
