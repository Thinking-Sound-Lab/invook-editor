// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export interface StoredObject {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly size: number;
}

export interface BlobReader {
  get(key: string): Promise<StoredObject | null>;
  list(prefix: string): Promise<readonly { readonly key: string; readonly size: number }[]>;
}

export interface BlobWriter {
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface MultipartPart {
  readonly partNumber: number;
  readonly etag: string;
}

export interface UploadSigner {
  presignPut(input: {
    readonly key: string;
    readonly contentType: string;
    readonly expiresInSeconds: number;
    /** The signature is valid only for a body of this size. */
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

/** Read, write and presign. Callers that only need bytes take `BlobReader` or `BlobWriter`. */
export interface BlobStore extends BlobReader, BlobWriter, UploadSigner {}
