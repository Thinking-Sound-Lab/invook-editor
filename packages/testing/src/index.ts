// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/testing" as const;
export const dependsOn = [portsPackageId, schemaPackageId] as const;

export {
  assetContract,
  billingReposContract,
  blobStoreContract,
  identityDirectoryContract,
  projectRepoContract,
  tokenVerifierContract,
} from "./contracts.js";
export { createMemoryBlobStore } from "./memory-blob.js";
export type { MemoryBlobStore } from "./memory-blob.js";
export {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryFootageRepo,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemorySubscriptionRepo,
  createMemoryUserRepo,
} from "./memory-repos.js";
export { createFixedDirectory, createFixedUserVerifier } from "./memory-services.js";
