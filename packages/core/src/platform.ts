// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  ApiKeyRepo,
  AssetRepo,
  BlobStore,
  GrantRepo,
  PairingRepo,
  ProjectRepo,
  UserRepo,
} from "@invook/ports";

export interface Platform {
  readonly projects: ProjectRepo;
  readonly assets: AssetRepo;
  readonly grants: GrantRepo;
  readonly apiKeys: ApiKeyRepo;
  readonly pairing: PairingRepo;
  readonly users: UserRepo;
  readonly blobs: BlobStore;
  now(): string;
  newId(prefix: string): string;
  readonly appOrigin: string;
  /** Browser origin that serves Home, Cut, and Profile. */
  readonly webOrigin: string;
  describeUpload(input: {
    readonly assetId: string;
    readonly key: string;
    readonly contentType: string;
    readonly sizeBytes: number;
  }): Promise<{ readonly uploadUrl: string; readonly expiresAt: string }>;
}
