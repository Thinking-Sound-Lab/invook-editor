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
  FetchRequest,
  FetchResult,
  IngestArtifact,
  IngestRequest,
  IngestResult,
  MediaFunctions,
  SequenceHint,
} from "./media.js";
export type { RealtimeBus, RealtimeMessage } from "./realtime.js";
export type {
  AssembleRequest,
  AssembleResult,
  AudioRequest,
  AudioResult,
  ChunkRequest,
  ChunkResult,
  RenderBackend,
  SceneFileContent,
  StillRequest,
  StillResult,
} from "./render.js";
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
export type { JobKind, JobRef, JobStatus, WorkflowEngine } from "./workflow.js";
