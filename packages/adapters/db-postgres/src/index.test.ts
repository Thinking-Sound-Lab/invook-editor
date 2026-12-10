// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { assetContract, billingReposContract, projectRepoContract } from "@invook/testing";
import { describe, expect, it } from "vitest";
import { createRepositories, type Database } from "./index.js";
import * as tables from "./schema.js";

function platformMigration(): string {
  const directory = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
  return readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => readFileSync(join(directory, name), "utf8"))
    .join("\n");
}

describe("@invook/db-postgres", () => {
  it("stores projects and assets, and hides other owners", async () => {
    const client = new PGlite();
    const migration = platformMigration();
    await client.exec(migration);
    const created = await client.query<{ result: string }>(
      `SELECT pg_get_function_result(p.oid) AS result
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'auth' AND p.proname = 'uid'`,
    );
    expect(created.rows.map((row) => row.result.trim())).toEqual(["text"]);
    const db = drizzle(client, { schema: tables }) as unknown as Database;
    const repos = createRepositories(db, { kind: "system" });
    await projectRepoContract(repos.projects);
    await assetContract(repos.assets);

    const other = createRepositories(db, { kind: "user", userId: "user_2" });
    expect(await other.projects.get("prj_contract")).toBeNull();
    const owner = createRepositories(db, { kind: "user", userId: "user_1" });
    expect((await owner.projects.get("prj_contract"))?.ownerId).toBe("user_1");
    expect(await other.assets.get("ast_1")).toBeNull();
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

    // The unused access token hook and its table are gone.
    const leftovers = await client.query<{ name: string }>(
      `SELECT proname AS name FROM pg_proc WHERE proname = 'custom_access_token_hook'
       UNION ALL SELECT tablename FROM pg_tables WHERE tablename = 'hook_events'`,
    );
    expect(leftovers.rows).toEqual([]);
    // PGlite boots and migrates in about 1.5 s alone, but much slower beside ffmpeg tests.
  }, 30_000);

  it("stores plans and footage, which people can read but not change", async () => {
    const client = new PGlite();
    await client.exec(platformMigration());
    // The migrations run again on every deploy.
    await client.exec(platformMigration());
    const db = drizzle(client, { schema: tables }) as unknown as Database;
    const system = createRepositories(db, { kind: "system" });
    await billingReposContract(system.subscriptions, system.footage);

    const owner = createRepositories(db, { kind: "user", userId: "user_1" });
    const other = createRepositories(db, { kind: "user", userId: "user_2" });
    expect((await owner.subscriptions.get("sub_contract"))?.plan).toBe("pro");
    expect(await other.subscriptions.get("sub_contract")).toBeNull();
    expect(await other.footage.totalSince("user_1", "2026-01-01T00:00:00.000Z")).toBe(0);

    // A person cannot give themselves a plan.
    const stored = await owner.subscriptions.get("sub_contract");
    await expect(
      owner.subscriptions.upsert({ ...stored!, plan: "studio", id: "sub_mine" }),
    ).rejects.toThrow();
    // Uploads are counted as the uploader, and only for themselves.
    await owner.footage.record({
      assetId: "ast_user",
      userId: "user_1",
      seconds: 60,
      createdAt: "2026-12-03T00:00:00.000Z",
    });
    expect(await owner.footage.totalSince("user_1", "2026-12-01T00:00:00.000Z")).toBe(150.5);
    await expect(
      other.footage.record({
        assetId: "ast_forged",
        userId: "user_2",
        seconds: -100,
        createdAt: "2026-12-03T00:00:00.000Z",
      }),
    ).rejects.toThrow();
    await expect(
      other.footage.record({
        assetId: "ast_forged",
        userId: "user_1",
        seconds: 1,
        createdAt: "2026-12-03T00:00:00.000Z",
      }),
    ).rejects.toThrow();

    // Supabase's Data API runs signed-in people as `authenticated`, which reaches
    // no Invook table, so nobody can skip the API's checks.
    const deniedToDataApi = async (statement: string): Promise<boolean> => {
      await client.exec("BEGIN; SET LOCAL ROLE authenticated;");
      try {
        await client.exec(statement);
        return false;
      } catch (error) {
        return /permission denied/.test(String(error));
      } finally {
        await client.exec("ROLLBACK");
      }
    };
    expect(await deniedToDataApi("SELECT count(*) FROM subscriptions")).toBe(true);
    expect(
      await deniedToDataApi(
        "INSERT INTO footage_usage VALUES ('ast_x', 'user_1', -1e9, '9999-12-31')",
      ),
    ).toBe(true);
    expect(await deniedToDataApi("UPDATE assets SET status = 'ready'")).toBe(true);
    expect(await deniedToDataApi("SELECT count(*) FROM projects")).toBe(true);
  }, 30_000);

  it("keeps owners apart where the API's roles cannot reach the auth schema", async () => {
    const client = new PGlite();
    await client.exec(platformMigration());
    // Hosted Supabase: postgres cannot grant the auth schema, so these grants never land.
    await client.exec(`
      REVOKE USAGE ON SCHEMA auth FROM invook_user, invook_system, invook_login, authenticated;
      REVOKE EXECUTE ON FUNCTION auth.uid() FROM invook_user, invook_system, invook_login, authenticated, PUBLIC;
    `);
    const db = drizzle(client, { schema: tables }) as unknown as Database;
    await projectRepoContract(createRepositories(db, { kind: "system" }).projects);
    const owner = createRepositories(db, { kind: "user", userId: "user_1" });
    const other = createRepositories(db, { kind: "user", userId: "user_2" });
    expect((await owner.projects.get("prj_contract"))?.ownerId).toBe("user_1");
    expect(await other.projects.get("prj_contract")).toBeNull();
    const policies = await client.query<{ name: string }>(
      `SELECT policyname AS name FROM pg_policies
       WHERE schemaname = 'public' AND (qual LIKE '%auth.uid%' OR with_check LIKE '%auth.uid%')`,
    );
    expect(policies.rows).toEqual([]);
  }, 30_000);

  it("keeps an existing uuid auth.uid() and still creates the tables", async () => {
    const client = new PGlite();
    await client.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE FUNCTION auth.uid() RETURNS uuid
      LANGUAGE sql STABLE AS $$
        SELECT '11111111-1111-1111-1111-111111111111'::uuid
      $$;
    `);
    await client.exec(platformMigration());
    const functions = await client.query<{ result: string; source: string }>(
      `SELECT pg_get_function_result(p.oid) AS result, pg_get_functiondef(p.oid) AS source
       FROM pg_proc p
       JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'auth' AND p.proname = 'uid'`,
    );
    expect(functions.rows).toHaveLength(1);
    expect(functions.rows[0]?.result.trim()).toBe("uuid");
    expect(functions.rows[0]?.source).toContain("11111111-1111-1111-1111-111111111111");
    expect(functions.rows[0]?.source).not.toContain("request.jwt.claims");
    const uid = await client.query<{ uid: string }>("SELECT auth.uid()::text AS uid");
    expect(uid.rows[0]?.uid).toBe("11111111-1111-1111-1111-111111111111");
    const projects = await client.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' AND tablename = 'projects'",
    );
    expect(projects.rows[0]?.name).toBe("projects");
    const policies = await client.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM pg_policies WHERE schemaname = 'public'",
    );
    expect(policies.rows[0]?.count).toBeGreaterThan(0);
  });
});
