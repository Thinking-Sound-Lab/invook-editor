// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { AssetRecord, ProjectDocument, RenderRecord } from "@invook/schema";
import type {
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
} from "@invook/ports";

function stripUndefined<T extends object>(current: T, patch: Partial<T>): T {
  const next = { ...current };
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const value = patch[key];
    if (value !== undefined) {
      next[key] = value;
    }
  }
  return next;
}

export function createMemoryProjectRepo(): ProjectRepo {
  const projects = new Map<string, ProjectRecord>();
  const revisions: RevisionRecord[] = [];
  const snapshots = new Map<string, ProjectDocument>();

  return {
    async insert(record) {
      if (projects.has(record.id)) {
        throw new Error(`Project ${record.id} already exists`);
      }
      projects.set(record.id, record);
    },
    async get(id) {
      return projects.get(id) ?? null;
    },
    async list(query) {
      const text = query.text?.toLowerCase();
      const owned = [...projects.values()]
        .filter((project) => project.ownerId === query.ownerId)
        .filter((project) => (text ? project.name.toLowerCase().includes(text) : true))
        .sort(
          (left, right) =>
            right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
        );
      const start = query.cursor
        ? owned.findIndex((project) => project.id === query.cursor) + 1
        : 0;
      const window = owned.slice(Math.max(start, 0), Math.max(start, 0) + query.limit + 1);
      const page = window.slice(0, query.limit);
      const last = page[page.length - 1];
      return {
        projects: page,
        ...(window.length > query.limit && last ? { cursor: last.id } : {}),
      };
    },
    async append(input) {
      const current = projects.get(input.id);
      if (!current) {
        return { ok: false, revision: -1 };
      }
      if (current.document.revision !== input.expectedRevision) {
        return { ok: false, revision: current.document.revision };
      }
      projects.set(input.id, { ...current, document: input.document, updatedAt: input.now });
      revisions.push({
        projectId: input.id,
        revision: input.document.revision,
        ops: input.ops,
        inverses: input.inverses,
        authorId: input.authorId,
        createdAt: input.now,
      });
      if (input.document.revision % 50 === 0) {
        snapshots.set(`${input.id}:${input.document.revision}`, input.document);
      }
      return { ok: true };
    },
    async listRevisions(projectId, limit) {
      return revisions
        .filter((revision) => revision.projectId === projectId)
        .sort((left, right) => right.revision - left.revision)
        .slice(0, limit);
    },
    async getRevision(projectId, revision) {
      return (
        revisions.find((item) => item.projectId === projectId && item.revision === revision) ?? null
      );
    },
    async saveSnapshot(projectId, revision, document) {
      snapshots.set(`${projectId}:${revision}`, document);
    },
  };
}

export function createMemoryAssetRepo(): AssetRepo {
  const assets = new Map<string, AssetRecord>();
  return {
    async insert(record) {
      assets.set(record.id, record);
    },
    async get(id) {
      return assets.get(id) ?? null;
    },
    async list(query) {
      return [...assets.values()].filter(
        (asset) =>
          asset.projectId === query.projectId && (query.kind ? asset.kind === query.kind : true),
      );
    },
    async update(id, patch) {
      const current = assets.get(id);
      if (!current) {
        throw new Error(`Asset ${id} does not exist`);
      }
      const next = stripUndefined(current, patch);
      assets.set(id, next);
      return next;
    },
  };
}

export function createMemoryRenderRepo(): RenderRepo {
  const renders = new Map<string, RenderRecord>();
  return {
    async insert(record) {
      renders.set(record.id, record);
    },
    async get(id) {
      return renders.get(id) ?? null;
    },
    async listByProject(projectId) {
      return [...renders.values()].filter((render) => render.projectId === projectId);
    },
    async update(id, patch) {
      const current = renders.get(id);
      if (!current) {
        throw new Error(`Render ${id} does not exist`);
      }
      const next = stripUndefined(current, patch);
      renders.set(id, next);
      return next;
    },
  };
}

export function createMemoryGrantRepo(): GrantRepo {
  const grants = new Map<string, GrantRecord>();
  const key = (userId: string, clientId: string) => `${userId}:${clientId}`;
  return {
    async upsert(grant) {
      grants.set(key(grant.userId, grant.clientId), grant);
    },
    async getActive(userId, clientId) {
      const grant = grants.get(key(userId, clientId));
      if (!grant || grant.revokedAt) {
        return null;
      }
      return grant;
    },
    async touch(userId, clientId, now) {
      const grant = grants.get(key(userId, clientId));
      if (grant) {
        grants.set(key(userId, clientId), { ...grant, lastSeenAt: now });
      }
    },
    async listForUser(userId) {
      return [...grants.values()].filter((grant) => grant.userId === userId);
    },
  };
}

export function createMemoryApiKeyRepo(): ApiKeyRepo {
  const keys: ApiKeyRecord[] = [];
  return {
    async insert(record) {
      keys.push(record);
    },
    async getByHash(hash) {
      return keys.find((key) => key.hash === hash && !key.revokedAt) ?? null;
    },
  };
}

export function createMemoryPairingRepo(): PairingRepo {
  const codes = new Map<string, PairingRecord>();
  return {
    async insert(record) {
      codes.set(record.code, record);
    },
    async get(code) {
      return codes.get(code) ?? null;
    },
    async confirm(code, userId, token) {
      const current = codes.get(code);
      if (!current || current.userId) {
        return null;
      }
      const next = { ...current, userId, token };
      codes.set(code, next);
      return next;
    },
    async takeToken(code) {
      const current = codes.get(code);
      if (!current?.token) {
        return null;
      }
      codes.set(code, { ...current, token: null });
      return current;
    },
  };
}

export function createMemoryShareRepo(): ShareRepo {
  const shares = new Map<string, ShareRecord>();
  return {
    async insert(record) {
      shares.set(record.token, record);
    },
    async getActive(token) {
      const share = shares.get(token);
      if (!share || share.revokedAt) {
        return null;
      }
      return share;
    },
    async revoke(token, revokedAt) {
      const share = shares.get(token);
      if (!share || share.revokedAt) {
        return false;
      }
      shares.set(token, { ...share, revokedAt });
      return true;
    },
  };
}

export function createMemoryUserRepo(): UserRepo {
  const users = new Map<string, UserRecord>();
  return {
    async upsert(user) {
      users.set(user.id, user);
    },
    async get(id) {
      return users.get(id) ?? null;
    },
  };
}
