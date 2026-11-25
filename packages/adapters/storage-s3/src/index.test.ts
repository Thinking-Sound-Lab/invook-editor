// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { S3Client } from "@aws-sdk/client-s3";
import type { MultipartPart } from "@invook/ports";
import { blobStoreContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import {
  adapterId,
  createBlobStore,
  createS3ObjectClient,
  dependsOn,
  packageId,
  type ObjectClient,
} from "./index.js";

describe("@invook/storage-s3", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/storage-s3");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
    expect(adapterId).toBe("storage-s3");
  });

  it("satisfies the blob store contract through an injected client", async () => {
    await blobStoreContract(createBlobStore(memoryClient()));
  });

  it("presigns without calling the network", async () => {
    const client = createS3ObjectClient({
      region: "ap-south-1",
      endpoint: "http://127.0.0.1:9000",
      forcePathStyle: true,
      credentials: { accessKeyId: "local", secretAccessKey: "local-secret" },
      bucket: "invook",
    });
    const url = await client.presignPut({
      key: "media/a",
      contentType: "text/plain",
      expiresInSeconds: 60,
      contentLength: 1234,
    });
    expect(url).toContain("media/a");
    expect(url).toContain("content-length");
    expect(new S3Client({ region: "ap-south-1" })).toBeTruthy();
  });
});

function memoryClient(): ObjectClient {
  const objects = new Map<string, { body: Uint8Array; contentType: string }>();
  const uploads = new Map<string, Map<number, Uint8Array>>();
  return {
    async put({ key, body, contentType }) {
      objects.set(key, { body, contentType });
    },
    async get(key) {
      return objects.get(key) ?? null;
    },
    async delete(key) {
      objects.delete(key);
    },
    async list(prefix) {
      return [...objects.entries()]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, value]) => ({ key, size: value.body.byteLength }));
    },
    async presignPut({ key }) {
      return `http://s3.local/${key}?put=1`;
    },
    async presignGet({ key }) {
      return `http://s3.local/${key}?get=1`;
    },
    async createMultipart({ key }) {
      const uploadId = `upl_${uploads.size + 1}`;
      uploads.set(`${key}:${uploadId}`, new Map());
      return { uploadId };
    },
    async presignPart({ key, uploadId, partNumber }) {
      return `http://s3.local/${key}/${uploadId}/${partNumber}`;
    },
    async completeMultipart({ key, uploadId, parts }) {
      const stored = uploads.get(`${key}:${uploadId}`);
      const ordered = [...parts].sort((left, right) => left.partNumber - right.partNumber);
      const chunks = ordered.map(
        (part: MultipartPart) => stored?.get(part.partNumber) ?? new Uint8Array(),
      );
      const size = chunks.reduce((sum, part) => sum + part.byteLength, 0);
      const body = new Uint8Array(size);
      objects.set(key, { body, contentType: "application/octet-stream" });
    },
    async abortMultipart({ key, uploadId }) {
      uploads.delete(`${key}:${uploadId}`);
    },
  };
}
