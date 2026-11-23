// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/testing" as const;
export const dependsOn = [portsPackageId, schemaPackageId] as const;

export {
  assetAndRenderContract,
  blobStoreContract,
  identityDirectoryContract,
  mediaFunctionsContract,
  projectRepoContract,
  realtimeBusContract,
  renderBackendContract,
  tokenVerifierContract,
  workflowEngineContract,
  workflowStartCounter,
} from "./contracts.js";
export { createMemoryBlobStore } from "./memory-blob.js";
export type { MemoryBlobStore } from "./memory-blob.js";
export {
  createMemoryApiKeyRepo,
  createMemoryAssetRepo,
  createMemoryGrantRepo,
  createMemoryPairingRepo,
  createMemoryProjectRepo,
  createMemoryRenderRepo,
  createMemoryShareRepo,
  createMemoryUserRepo,
} from "./memory-repos.js";
export {
  createFixedDirectory,
  createFixedUserVerifier,
  createMemoryMedia,
  createMemoryRealtimeBus,
  createMemoryRenderBackend,
  createMemoryWorkflowEngine,
} from "./memory-services.js";
export { encodeRgbPng } from "./png.js";
