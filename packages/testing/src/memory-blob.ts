// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BlobStore, StoredObject } from "@invook/ports";

export function createMemoryBlobStore(): BlobStore {
  const objects = new Map<string, StoredObject>();

  return {
    async get(key) {
      return objects.get(key) ?? null;
    },
    async list(prefix) {
      return [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, size: value.size }));
    },
    async put(key, body, contentType) {
      objects.set(key, { body, contentType, size: body.byteLength });
    },
    async delete(key) {
      objects.delete(key);
    },
    async presignPut({ key, contentLength }) {
      return `memory://put/${encodeURIComponent(key)}?length=${contentLength}`;
    },
  };
}
