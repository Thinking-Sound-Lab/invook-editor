// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { BlobStore, StoredObject } from "@invook/ports";

interface MultipartUpload {
  readonly contentType: string;
  readonly parts: Map<number, Uint8Array>;
}

export interface MemoryBlobStore extends BlobStore {
  writePart(input: {
    readonly key: string;
    readonly uploadId: string;
    readonly partNumber: number;
    readonly body: Uint8Array;
  }): void;
}

export function createMemoryBlobStore(): MemoryBlobStore {
  const objects = new Map<string, StoredObject>();
  const uploads = new Map<string, MultipartUpload>();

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
    async presignGet({ key }) {
      return `memory://get/${encodeURIComponent(key)}`;
    },
    async createMultipart({ key, contentType }) {
      const uploadId = `upl_${uploads.size + 1}`;
      uploads.set(`${key}:${uploadId}`, { contentType, parts: new Map() });
      return { uploadId };
    },
    async presignPart({ key, uploadId, partNumber }) {
      return `memory://part/${encodeURIComponent(key)}/${uploadId}/${partNumber}`;
    },
    writePart({ key, uploadId, partNumber, body }) {
      const upload = uploads.get(`${key}:${uploadId}`);
      if (!upload) {
        throw new Error(`Unknown upload ${uploadId}`);
      }
      upload.parts.set(partNumber, body);
    },
    async completeMultipart({ key, uploadId, parts }) {
      const upload = uploads.get(`${key}:${uploadId}`);
      if (!upload) {
        throw new Error(`Unknown upload ${uploadId}`);
      }
      const ordered = [...parts].sort((left, right) => left.partNumber - right.partNumber);
      const chunks = ordered.map((part) => {
        const bytes = upload.parts.get(part.partNumber);
        if (!bytes) {
          throw new Error(`Missing part ${part.partNumber}`);
        }
        return bytes;
      });
      const size = chunks.reduce((sum, part) => sum + part.byteLength, 0);
      const body = new Uint8Array(size);
      let offset = 0;
      for (const part of chunks) {
        body.set(part, offset);
        offset += part.byteLength;
      }
      objects.set(key, { body, contentType: upload.contentType, size });
      uploads.delete(`${key}:${uploadId}`);
    },
    async abortMultipart({ key, uploadId }) {
      uploads.delete(`${key}:${uploadId}`);
    },
  };
}
