// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  AssetRecord,
  JsonValue,
  Permission,
  ProjectDocument,
  RenderRecord,
} from "@invook/schema";

export interface ProjectRecord {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly document: ProjectDocument;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface RevisionRecord {
  readonly projectId: string;
  readonly revision: number;
  readonly ops: readonly JsonValue[];
  readonly inverses: readonly JsonValue[];
  readonly authorId: string;
  readonly createdAt: string;
}

export interface ProjectRepo {
  insert(record: ProjectRecord): Promise<void>;
  get(id: string): Promise<ProjectRecord | null>;
  list(query: {
    readonly ownerId: string;
    readonly text?: string;
    readonly limit: number;
    readonly cursor?: string;
  }): Promise<{ readonly projects: readonly ProjectRecord[]; readonly cursor?: string }>;
  append(input: {
    readonly id: string;
    readonly expectedRevision: number;
    readonly document: ProjectDocument;
    readonly ops: readonly JsonValue[];
    readonly inverses: readonly JsonValue[];
    readonly authorId: string;
    readonly now: string;
  }): Promise<{ readonly ok: true } | { readonly ok: false; readonly revision: number }>;
  listRevisions(projectId: string, limit: number): Promise<readonly RevisionRecord[]>;
  getRevision(projectId: string, revision: number): Promise<RevisionRecord | null>;
  saveSnapshot(projectId: string, revision: number, document: ProjectDocument): Promise<void>;
}

export interface AssetRepo {
  insert(record: AssetRecord): Promise<void>;
  get(id: string): Promise<AssetRecord | null>;
  list(query: {
    readonly projectId: string;
    readonly kind?: AssetRecord["kind"];
  }): Promise<readonly AssetRecord[]>;
  update(
    id: string,
    patch: Partial<AssetRecord> & { readonly updatedAt: string },
  ): Promise<AssetRecord>;
}

export interface RenderRepo {
  insert(record: RenderRecord): Promise<void>;
  get(id: string): Promise<RenderRecord | null>;
  listByProject(projectId: string): Promise<readonly RenderRecord[]>;
  update(
    id: string,
    patch: Partial<RenderRecord> & { readonly updatedAt: string },
  ): Promise<RenderRecord>;
}

export interface GrantRecord {
  readonly id: string;
  readonly userId: string;
  readonly clientId: string;
  readonly permissions: readonly Permission[];
  readonly createdAt: string;
  readonly revokedAt: string | null;
  readonly lastSeenAt: string | null;
}

export interface GrantRepo {
  upsert(grant: GrantRecord): Promise<void>;
  getActive(userId: string, clientId: string): Promise<GrantRecord | null>;
  touch(userId: string, clientId: string, now: string): Promise<void>;
  listForUser(userId: string): Promise<readonly GrantRecord[]>;
}

export interface ApiKeyRecord {
  readonly id: string;
  readonly userId: string;
  readonly hash: string;
  readonly prefix: string;
  readonly permissions: readonly Permission[];
  readonly createdAt: string;
  readonly expiresAt: string | null;
  readonly revokedAt: string | null;
}

export interface ApiKeyRepo {
  insert(record: ApiKeyRecord): Promise<void>;
  getByHash(hash: string): Promise<ApiKeyRecord | null>;
}

export interface PairingRecord {
  readonly code: string;
  readonly permissions: readonly Permission[];
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly userId: string | null;
  readonly token: string | null;
}

export interface PairingRepo {
  insert(record: PairingRecord): Promise<void>;
  get(code: string): Promise<PairingRecord | null>;
  confirm(code: string, userId: string, token: string): Promise<PairingRecord | null>;
  takeToken(code: string): Promise<PairingRecord | null>;
}

export interface ShareRecord {
  readonly token: string;
  readonly projectId: string;
  readonly createdAt: string;
  readonly revokedAt: string | null;
}

export interface ShareRepo {
  insert(record: ShareRecord): Promise<void>;
  getActive(token: string): Promise<ShareRecord | null>;
  /** Marks a live link revoked. Returns false when the token is unknown or already revoked. */
  revoke(token: string, revokedAt: string): Promise<boolean>;
}

export interface UserRecord {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly createdAt: string;
}

export interface UserRepo {
  upsert(user: UserRecord): Promise<void>;
  get(id: string): Promise<UserRecord | null>;
}
