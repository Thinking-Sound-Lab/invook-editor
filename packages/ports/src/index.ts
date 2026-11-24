// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/ports" as const;
export const dependsOn = [schemaPackageId] as const;

export type {
  BlobReader,
  BlobStore,
  BlobWriter,
  MultipartPart,
  StoredObject,
  UploadSigner,
} from "./blob.js";
export type {
  DirectoryUser,
  IdentityDirectory,
  Principal,
  TokenVerifier,
  VerifiedToken,
} from "./identity.js";
export type {
  ApiKeyRecord,
  ApiKeyRepo,
  AssetRepo,
  GrantRecord,
  GrantRepo,
  PairingRecord,
  PairingRepo,
  ProjectRecord,
  ProjectRepo,
  RenderRepo,
  RevisionRecord,
  ShareRecord,
  ShareRepo,
  UserRecord,
  UserRepo,
} from "./repositories.js";
