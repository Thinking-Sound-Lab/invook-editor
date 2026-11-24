// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
  assetAndRenderContract,
  blobStoreContract,
  identityDirectoryContract,
  mediaFunctionsContract,
  projectRepoContract,
  realtimeBusContract,
  renderBackendContract,
  tokenVerifierContract,
  workflowEngineContract,
} from "./contracts.js";
import { createMemoryBlobStore } from "./memory-blob.js";
import {
  createMemoryAssetRepo,
  createMemoryProjectRepo,
  createMemoryRenderRepo,
} from "./memory-repos.js";
import {
  createFixedDirectory,
  createFixedUserVerifier,
  createMemoryMedia,
  createMemoryRealtimeBus,
  createMemoryRenderBackend,
  createMemoryWorkflowEngine,
} from "./memory-services.js";

describe("port contracts on the in-memory fakes", () => {
  it("covers every port that ships with this milestone", async () => {
    await blobStoreContract(createMemoryBlobStore());
    await projectRepoContract(createMemoryProjectRepo());
    await assetAndRenderContract(createMemoryAssetRepo(), createMemoryRenderRepo());
    await tokenVerifierContract(
      createFixedUserVerifier({
        token: "fixed",
        userId: "user_1",
        email: "a@example.com",
        clientId: "client_1",
        audience: "invook",
      }),
      "fixed",
      "user_1",
    );
    await identityDirectoryContract(
      createFixedDirectory({ id: "user_1", email: "a@example.com", displayName: "A" }),
      "user_1",
    );
    let starts = 0;
    await workflowEngineContract(
      createMemoryWorkflowEngine({
        onStart: async () => {
          starts += 1;
        },
      }),
    );
    expect(starts).toBe(2);
    await renderBackendContract(createMemoryRenderBackend());
    await mediaFunctionsContract(createMemoryMedia());
    await realtimeBusContract(createMemoryRealtimeBus());
  });
});
