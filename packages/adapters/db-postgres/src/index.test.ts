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
    const db = drizzle(client, { schema: tables }) as unknown as Database;
    const repos = createRepositories(db);
    await projectRepoContract(repos.projects);
    await assetAndRenderContract(repos.assets, repos.renders);

    await client.exec("SET ROLE invook_rls");
    await client.exec("SELECT set_config('request.jwt.claim.sub', 'user_1', false)");
    const own = await client.query<{ id: string }>("SELECT id FROM projects");
    expect(own.rows.map((row) => row.id)).toEqual(["prj_contract"]);
    await client.exec("SELECT set_config('request.jwt.claim.sub', 'user_2', false)");
    const other = await client.query<{ id: string }>("SELECT id FROM projects");
    expect(other.rows).toEqual([]);
  });
});
