// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type S3ClientConfig,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { BlobStore, MultipartPart } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/storage-s3" as const;
export const adapterId = "storage-s3" as const;
export const dependsOn = [portsPackageId] as const;

export interface ObjectClient {
  put(input: {
    readonly key: string;
    readonly body: Uint8Array;
    readonly contentType: string;
  }): Promise<void>;
  get(key: string): Promise<{ readonly body: Uint8Array; readonly contentType: string } | null>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<readonly { readonly key: string; readonly size: number }[]>;
  presignPut(input: {
    readonly key: string;
    readonly contentType: string;
    readonly expiresInSeconds: number;
    readonly contentLength: number;
  }): Promise<string>;
  presignGet(input: { readonly key: string; readonly expiresInSeconds: number }): Promise<string>;
  createMultipart(input: {
    readonly key: string;
    readonly contentType: string;
  }): Promise<{ readonly uploadId: string }>;
  presignPart(input: {
    readonly key: string;
    readonly uploadId: string;
    readonly partNumber: number;
    readonly expiresInSeconds: number;
  }): Promise<string>;
  completeMultipart(input: {
    readonly key: string;
    readonly uploadId: string;
    readonly parts: readonly MultipartPart[];
  }): Promise<void>;
  abortMultipart(input: { readonly key: string; readonly uploadId: string }): Promise<void>;
}

export function createBlobStore(client: ObjectClient): BlobStore {
  return {
    get: async (key) => {
      const stored = await client.get(key);
      return stored
        ? { body: stored.body, contentType: stored.contentType, size: stored.body.byteLength }
        : null;
    },
    list: (prefix) => client.list(prefix),
    put: (key, body, contentType) => client.put({ key, body, contentType }),
    delete: (key) => client.delete(key),
    presignPut: (input) => client.presignPut(input),
    presignGet: (input) => client.presignGet(input),
    createMultipart: (input) => client.createMultipart(input),
    presignPart: (input) => client.presignPart(input),
    completeMultipart: (input) => client.completeMultipart(input),
    abortMultipart: (input) => client.abortMultipart(input),
  };
}

interface CommandSender {
  send(command: unknown): Promise<{
    Body?: AsyncIterable<Uint8Array>;
    ContentType?: string;
    UploadId?: string;
    Contents?: { Key?: string; Size?: number }[];
  }>;
}

/** Builds an S3 or MinIO client. Pass `endpoint` and `forcePathStyle` for MinIO. */
export function createS3ObjectClient(
  config: S3ClientConfig & { readonly bucket: string },
): ObjectClient {
  const client = new S3Client(config);
  return createS3ObjectClientFrom(client, config.bucket);
}

/** Creates the bucket when a local MinIO (or other S3) does not have it yet. */
export async function ensureBucket(
  config: S3ClientConfig & { readonly bucket: string },
): Promise<void> {
  const { bucket, ...clientConfig } = config;
  const client = new S3Client(clientConfig);
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

export function createS3ObjectClientFrom(client: CommandSender, bucket: string): ObjectClient {
  const signer = client as S3Client;
  return {
    async put({ key, body, contentType }) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },
    async get(key) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        if (!result.Body) {
          return null;
        }
        const chunks: Uint8Array[] = [];
        for await (const chunk of result.Body) {
          chunks.push(chunk);
        }
        const size = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
        const body = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          body.set(chunk, offset);
          offset += chunk.byteLength;
        }
        return { body, contentType: result.ContentType ?? "application/octet-stream" };
      } catch (error) {
        if (isMissing(error)) {
          return null;
        }
        throw error;
      }
    },
    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
    async list(prefix) {
      const result = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }),
      );
      return (result.Contents ?? []).flatMap((item) =>
        item.Key ? [{ key: item.Key, size: item.Size ?? 0 }] : [],
      );
    },
    presignPut({ key, contentType, expiresInSeconds, contentLength }) {
      return getSignedUrl(
        signer,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
          ContentLength: contentLength,
        }),
        {
          expiresIn: expiresInSeconds,
        },
      );
    },
    presignGet({ key, expiresInSeconds }) {
      return getSignedUrl(signer, new GetObjectCommand({ Bucket: bucket, Key: key }), {
        expiresIn: expiresInSeconds,
      });
    },
    async createMultipart({ key, contentType }) {
      const result = await client.send(
        new CreateMultipartUploadCommand({ Bucket: bucket, Key: key, ContentType: contentType }),
      );
      if (!result.UploadId) {
        throw new Error("S3 did not return an upload id");
      }
      return { uploadId: result.UploadId };
    },
    presignPart({ key, uploadId, partNumber, expiresInSeconds }) {
      return getSignedUrl(
        signer,
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: partNumber,
        }),
        {
          expiresIn: expiresInSeconds,
        },
      );
    },
    async completeMultipart({ key, uploadId, parts }) {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((part) => ({ ETag: part.etag, PartNumber: part.partNumber })),
          },
        }),
      );
    },
    async abortMultipart({ key, uploadId }) {
      await client.send(
        new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }),
      );
    },
  };
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error.name === "NoSuchKey" || error.name === "NotFound")
  );
}
