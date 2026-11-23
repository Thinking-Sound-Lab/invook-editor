// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { assetAndRenderContract, projectRepoContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import { adapterId, createRepositories, dependsOn, packageId, type Database } from "./index.js";
import * as tables from "./schema.js";

describe("@invook/db-postgres", () => {
  it("identifies the package", () => {
    expect(packageId).toBe("@invook/db-postgres");
    expect([...dependsOn]).toEqual(["@invook/ports"]);
    expect(adapterId).toBe("db-postgres");
  });

  it("stores projects, assets and renders, and hides other owners", async () => {
    const client = new PGlite();
    const migration = readFileSync(
      new URL("../../../../supabase/migrations/20261123120000_platform.sql", import.meta.url),
      "utf8",
    );
    await client.exec(migration);
    await client.exec("SELECT set_config('invook.mcp_audience', 'https://example/mcp', false)");
    const db = drizzle(client, { schema: tables }) as unknown as Database;
    const repos = createRepositories(db, { kind: "system" });
    await projectRepoContract(repos.projects);
    await assetAndRenderContract(repos.assets, repos.renders);

    const other = createRepositories(db, { kind: "user", userId: "user_2" });
    expect(await other.projects.get("prj_contract")).toBeNull();
    const owner = createRepositories(db, { kind: "user", userId: "user_1" });
    expect((await owner.projects.get("prj_contract"))?.ownerId).toBe("user_1");
    expect(await other.assets.get("ast_1")).toBeNull();
    expect(await other.renders.get("rnd_1")).toBeNull();
    await repos.apiKeys.insert({
      id: "key_1",
      userId: "user_1",
      hash: "hash_1",
      prefix: "inv_hash",
      permissions: ["projects:read"],
      createdAt: "2026-11-23T00:00:00.000Z",
      expiresAt: null,
      revokedAt: null,
    });
    expect(await other.apiKeys.getByHash("hash_1")).toBeNull();
    expect((await owner.apiKeys.getByHash("hash_1"))?.userId).toBe("user_1");

    const withClient = await client.query<{ claims: { aud?: string } }>(
      `SELECT public.custom_access_token_hook('{"claims":{"sub":"user_1","client_id":"claude"}}'::jsonb)->'claims' AS claims`,
    );
    expect(withClient.rows[0]?.claims.aud).toBe("https://example/mcp");
    const password = await client.query<{ claims: { aud?: string; sub?: string } }>(
      `SELECT public.custom_access_token_hook('{"claims":{"sub":"user_1","aud":"authenticated"}}'::jsonb)->'claims' AS claims`,
    );
    expect(password.rows[0]?.claims.aud).toBe("authenticated");
    expect(password.rows[0]?.claims.sub).toBe("user_1");
    const logged = await client.query<{ id: string }>(
      "SELECT event->'claims'->>'client_id' AS id FROM hook_events",
    );
    expect(logged.rows.map((row) => row.id)).toEqual(["claude", null]);
  });
});
