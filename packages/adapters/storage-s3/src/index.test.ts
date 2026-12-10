// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { S3Client } from "@aws-sdk/client-s3";
import { blobStoreContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import { createBlobStore, createS3ObjectClient, type ObjectClient } from "./index.js";

describe("@invook/storage-s3", () => {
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
  };
}
