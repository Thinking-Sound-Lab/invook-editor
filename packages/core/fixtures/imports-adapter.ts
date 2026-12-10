// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Deliberate architecture violation used by scripts/check-architecture.mjs.
 * It is excluded from the package build. Do not import it.
 */
import { createBlobStore } from "../../adapters/storage-s3/src/index.ts";

export const violation = createBlobStore;
