// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { and, desc, eq, ilike, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import type {
  ApiKeyRepo,
  AssetRepo,
  GrantRecord,
  GrantRepo,
  PairingRecord,
  PairingRepo,
  ProjectRecord,
  ProjectRepo,
  RenderRepo,
  ShareRepo,
  UserRepo,
} from "@invook/ports";
import {
  assetRecordSchema,
  projectDocumentSchema,
  renderRecordSchema,
  type AssetRecord,
  type RenderRecord,
} from "@invook/schema";
import * as tables from "./schema.js";

export type Database = PostgresJsDatabase<typeof tables>;

export interface Repositories {
  readonly projects: ProjectRepo;
  readonly assets: AssetRepo;
  readonly renders: RenderRepo;
  readonly grants: GrantRepo;
  readonly apiKeys: ApiKeyRepo;
  readonly pairing: PairingRepo;
  readonly shares: ShareRepo;
  readonly users: UserRepo;
}

export function createPostgresRepositories(
  connectionString: string,
): Repositories & { close(): Promise<void> } {
  const sqlClient = postgres(connectionString, { max: 10 });
  const db = drizzle(sqlClient, { schema: tables });
  return { ...createRepositories(db), close: () => sqlClient.end() };
}

export function createRepositories(db: Database): Repositories {
  return {
    projects: createProjects(db),
    assets: createAssets(db),
    renders: createRenders(db),
    grants: createGrants(db),
    apiKeys: createApiKeys(db),
    pairing: createPairing(db),
    shares: createShares(db),
    users: createUsers(db),
  };
}

function createProjects(db: Database): ProjectRepo {
  return {
    async insert(record) {
      await db.insert(tables.projects).values(record);
    },
    async get(id) {
      const row = await first(db.select().from(tables.projects).where(eq(tables.projects.id, id)));
      return row ? projectFrom(row) : null;
    },
    async list(query) {
      const filters = [eq(tables.projects.ownerId, query.ownerId)];
      if (query.text) {
        filters.push(ilike(tables.projects.name, `%${query.text.replaceAll("%", "\\%")}%`));
      }
      if (query.cursor) {
        const cursor = await first(
          db.select().from(tables.projects).where(eq(tables.projects.id, query.cursor)),
        );
        if (cursor) {
          filters.push(
            sql`(${tables.projects.createdAt}, ${tables.projects.id}) < (${cursor.createdAt}, ${cursor.id})`,
          );
        }
      }
      const rows = await db
        .select()
        .from(tables.projects)
        .where(and(...filters))
        .orderBy(desc(tables.projects.createdAt), desc(tables.projects.id))
        .limit(query.limit + 1);
      const page = rows.slice(0, query.limit);
      const last = page[page.length - 1];
      return {
        projects: page.map(projectFrom),
        ...(rows.length > query.limit && last ? { cursor: last.id } : {}),
      };
    },
    async append(input) {
      return db.transaction(async (tx) => {
        const updated = await tx
          .update(tables.projects)
          .set({ document: input.document, updatedAt: input.now })
          .where(
            and(
              eq(tables.projects.id, input.id),
              sql`(${tables.projects.document}->>'revision')::int = ${input.expectedRevision}`,
            ),
          )
          .returning();
        if (!updated[0]) {
          const current = await first(
            tx.select().from(tables.projects).where(eq(tables.projects.id, input.id)),
          );
          const revision = current ? projectDocumentSchema.parse(current.document).revision : -1;
          return { ok: false as const, revision };
        }
        await tx.insert(tables.revisions).values({
          projectId: input.id,
          revision: input.document.revision,
          ops: [...input.ops],
          inverses: [...input.inverses],
          authorId: input.authorId,
          createdAt: input.now,
        });
        if (input.document.revision % 50 === 0) {
          await tx
            .insert(tables.snapshots)
            .values({
              projectId: input.id,
              revision: input.document.revision,
              document: input.document,
            })
            .onConflictDoNothing();
        }
        return { ok: true as const };
      });
    },
    async listRevisions(projectId, limit) {
      const rows = await db
        .select()
        .from(tables.revisions)
        .where(eq(tables.revisions.projectId, projectId))
        .orderBy(desc(tables.revisions.revision))
        .limit(limit);
      return rows.map((row) => ({
        projectId: row.projectId,
        revision: row.revision,
        ops: row.ops,
        inverses: row.inverses,
        authorId: row.authorId,
        createdAt: row.createdAt,
      }));
    },
    async getRevision(projectId, revision) {
      const row = await first(
        db
          .select()
          .from(tables.revisions)
          .where(
            and(eq(tables.revisions.projectId, projectId), eq(tables.revisions.revision, revision)),
          ),
      );
      return row
        ? {
            projectId: row.projectId,
            revision: row.revision,
            ops: row.ops,
            inverses: row.inverses,
            authorId: row.authorId,
            createdAt: row.createdAt,
          }
        : null;
    },
    async saveSnapshot(projectId, revision, document) {
      await db
        .insert(tables.snapshots)
        .values({ projectId, revision, document })
        .onConflictDoUpdate({
          target: [tables.snapshots.projectId, tables.snapshots.revision],
          set: { document },
        });
    },
  };
}

function createAssets(db: Database): AssetRepo {
  return {
    async insert(record) {
      await db.insert(tables.assets).values(assetToRow(record));
    },
    async get(id) {
      const row = await first(db.select().from(tables.assets).where(eq(tables.assets.id, id)));
      return row ? assetRecordSchema.parse(assetFrom(row)) : null;
    },
    async list(query) {
      const filters = [eq(tables.assets.projectId, query.projectId)];
      if (query.kind) {
        filters.push(eq(tables.assets.kind, query.kind));
      }
      const rows = await db
        .select()
        .from(tables.assets)
        .where(and(...filters));
      return rows.map((row) => assetRecordSchema.parse(assetFrom(row)));
    },
    async update(id, patch) {
      const current = await first(db.select().from(tables.assets).where(eq(tables.assets.id, id)));
      if (!current) {
        throw new Error(`Asset ${id} does not exist`);
      }
      const next = assetRecordSchema.parse({ ...assetFrom(current), ...defined(patch) });
      await db.update(tables.assets).set(assetToRow(next)).where(eq(tables.assets.id, id));
      return next;
    },
  };
}

function createRenders(db: Database): RenderRepo {
  return {
    async insert(record) {
      await db.insert(tables.renders).values(renderToRow(record));
    },
    async get(id) {
      const row = await first(db.select().from(tables.renders).where(eq(tables.renders.id, id)));
      return row ? renderRecordSchema.parse(renderFrom(row)) : null;
    },
    async listByProject(projectId) {
      const rows = await db
        .select()
        .from(tables.renders)
        .where(eq(tables.renders.projectId, projectId));
      return rows.map((row) => renderRecordSchema.parse(renderFrom(row)));
    },
    async update(id, patch) {
      const current = await first(
        db.select().from(tables.renders).where(eq(tables.renders.id, id)),
      );
      if (!current) {
        throw new Error(`Render ${id} does not exist`);
      }
      const next = renderRecordSchema.parse({ ...renderFrom(current), ...defined(patch) });
      await db.update(tables.renders).set(renderToRow(next)).where(eq(tables.renders.id, id));
      return next;
    },
  };
}

function createGrants(db: Database): GrantRepo {
  return {
    async upsert(grant) {
      const row = { ...grant, permissions: [...grant.permissions] };
      await db
        .insert(tables.grants)
        .values(row)
        .onConflictDoUpdate({ target: tables.grants.id, set: row });
    },
    async getActive(userId, clientId) {
      const rows = await db
        .select()
        .from(tables.grants)
        .where(and(eq(tables.grants.userId, userId), eq(tables.grants.clientId, clientId)));
      const row = rows.find((item) => item.revokedAt === null);
      return row ? grantFrom(row) : null;
    },
    async touch(userId, clientId, now) {
      await db
        .update(tables.grants)
        .set({ lastSeenAt: now })
        .where(and(eq(tables.grants.userId, userId), eq(tables.grants.clientId, clientId)));
    },
    async listForUser(userId) {
      const rows = await db.select().from(tables.grants).where(eq(tables.grants.userId, userId));
      return rows.map(grantFrom);
    },
  };
}

function createApiKeys(db: Database): ApiKeyRepo {
  return {
    async insert(record) {
      await db.insert(tables.apiKeys).values({ ...record, permissions: [...record.permissions] });
    },
    async getByHash(hash) {
      const row = await first(
        db.select().from(tables.apiKeys).where(eq(tables.apiKeys.hash, hash)),
      );
      if (!row || row.revokedAt) {
        return null;
      }
      return row;
    },
  };
}

function createPairing(db: Database): PairingRepo {
  return {
    async insert(record) {
      await db
        .insert(tables.pairingCodes)
        .values({ ...record, permissions: [...record.permissions] });
    },
    async get(code) {
      const row = await first(
        db.select().from(tables.pairingCodes).where(eq(tables.pairingCodes.code, code)),
      );
      return row ? pairingFrom(row) : null;
    },
    async confirm(code, userId, token) {
      const updated = await db
        .update(tables.pairingCodes)
        .set({ userId, token })
        .where(and(eq(tables.pairingCodes.code, code), sql`${tables.pairingCodes.userId} is null`))
        .returning();
      const row = updated[0];
      return row ? pairingFrom(row) : null;
    },
    async takeToken(code) {
      return db.transaction(async (tx) => {
        const current = await first(
          tx
            .select()
            .from(tables.pairingCodes)
            .where(eq(tables.pairingCodes.code, code))
            .for("update"),
        );
        if (!current?.token) {
          return null;
        }
        await tx
          .update(tables.pairingCodes)
          .set({ token: null })
          .where(eq(tables.pairingCodes.code, code));
        return pairingFrom(current);
      });
    },
  };
}

function createShares(db: Database): ShareRepo {
  return {
    async insert(record) {
      await db.insert(tables.shareLinks).values(record);
    },
    async getActive(token) {
      const row = await first(
        db.select().from(tables.shareLinks).where(eq(tables.shareLinks.token, token)),
      );
      return row && row.revokedAt === null ? row : null;
    },
  };
}

function createUsers(db: Database): UserRepo {
  return {
    async upsert(user) {
      await db
        .insert(tables.profiles)
        .values(user)
        .onConflictDoUpdate({
          target: tables.profiles.id,
          set: { email: user.email, displayName: user.displayName },
        });
    },
    async get(id) {
      const row = await first(db.select().from(tables.profiles).where(eq(tables.profiles.id, id)));
      return row ?? null;
    },
  };
}

function projectFrom(row: typeof tables.projects.$inferSelect): ProjectRecord {
  return { ...row, document: projectDocumentSchema.parse(row.document) };
}

function assetToRow(record: AssetRecord) {
  return record;
}

function assetFrom(row: typeof tables.assets.$inferSelect): AssetRecord {
  return {
    ...row,
    durationFrames: row.durationFrames,
    width: row.width,
    height: row.height,
    fps: row.fps,
    frameCount: row.frameCount,
    originalKey: row.originalKey,
    proxyKey: row.proxyKey,
    sourceUrl: row.sourceUrl,
    attribution: row.attribution,
    error: row.error,
  };
}

function renderToRow(record: RenderRecord) {
  return record;
}

function renderFrom(row: typeof tables.renders.$inferSelect): RenderRecord {
  return row;
}

function grantFrom(row: typeof tables.grants.$inferSelect): GrantRecord {
  return { ...row, revokedAt: row.revokedAt, lastSeenAt: row.lastSeenAt };
}

function pairingFrom(row: typeof tables.pairingCodes.$inferSelect): PairingRecord {
  return { ...row, userId: row.userId, token: row.token };
}

function defined<T extends object>(patch: Partial<T>): Partial<T> {
  const next: Partial<T> = {};
  for (const key of Object.keys(patch) as (keyof T)[]) {
    const value = patch[key];
    if (value !== undefined) {
      next[key] = value;
    }
  }
  return next;
}

async function first<T>(query: PromiseLike<T[]>): Promise<T | undefined> {
  const rows = await query;
  return rows[0];
}
