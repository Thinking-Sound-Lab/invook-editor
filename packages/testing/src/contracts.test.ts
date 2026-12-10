// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { describe, it } from "vitest";
import { assetContract, blobStoreContract, projectRepoContract } from "./contracts.js";
import { createMemoryBlobStore } from "./memory-blob.js";
import { createMemoryAssetRepo, createMemoryProjectRepo } from "./memory-repos.js";

describe("port contracts on the in-memory fakes", () => {
  it("covers storage, projects and assets", async () => {
    await blobStoreContract(createMemoryBlobStore());
    await projectRepoContract(createMemoryProjectRepo());
    await assetContract(createMemoryAssetRepo());
  });
});
