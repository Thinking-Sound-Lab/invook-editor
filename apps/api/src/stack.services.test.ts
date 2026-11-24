// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execSql, createPostgresGateway } from "@invook/db-postgres";
import { createBlobStore, createS3ObjectClient, ensureBucket } from "@invook/storage-s3";
import { assetAndRenderContract, blobStoreContract, projectRepoContract } from "@invook/testing";
import { describe, expect, it } from "vitest";

const adminUrl = process.env.INVOOK_DATABASE_ADMIN_URL;
const databaseUrl = process.env.INVOOK_DATABASE_URL;
const endpoint = process.env.S3_ENDPOINT;
const enabled = Boolean(adminUrl && databaseUrl && endpoint);

const migration = readFileSync(
  fileURLToPath(
    new URL("../../../supabase/migrations/20261123120000_platform.sql", import.meta.url),
  ),
  "utf8",
);

describe.skipIf(!enabled)("Postgres and MinIO", () => {
  it("stores projects, assets and uploads", async () => {
    if (!adminUrl || !databaseUrl || !endpoint) {
      return;
    }
    await execSql(adminUrl, migration);
    await execSql(
      adminUrl,
      "ALTER ROLE invook_login WITH LOGIN PASSWORD 'invook'; TRUNCATE profiles, projects, revisions, snapshots, assets, renders, grants, api_keys, pairing_codes, share_links, hook_events RESTART IDENTITY;",
    );
    await execSql(
      databaseUrl,
      readFileSync(
        fileURLToPath(new URL("../../../supabase/tests/rls.sql", import.meta.url)),
        "utf8",
      ),
    );
    const gateway = createPostgresGateway(databaseUrl);
    const system = gateway.forActor({ kind: "system" });
    await projectRepoContract(system.projects);
    await assetAndRenderContract(system.assets, system.renders);
    const other = gateway.forActor({ kind: "user", userId: "user_2" });
    expect(await other.projects.get("prj_contract")).toBeNull();
    expect(await other.assets.get("ast_1")).toBeNull();
    expect(await other.renders.get("rnd_1")).toBeNull();
    await system.apiKeys.insert({
      id: "key_live",
      userId: "user_1",
      hash: "hash_live",
      prefix: "inv_live",
      permissions: ["projects:read"],
      createdAt: "2026-11-23T00:00:00.000Z",
      expiresAt: null,
      revokedAt: null,
    });
    expect(await other.apiKeys.getByHash("hash_live")).toBeNull();

    const hooked = await execSql(
      adminUrl,
      `WITH cfg AS (
           SELECT set_config('invook.mcp_audience', 'https://example/mcp', false) AS audience
         )
         SELECT public.custom_access_token_hook('{"claims":{"sub":"user_1","client_id":"claude"}}'::jsonb)->'claims'->>'aud' AS aud
         FROM cfg`,
    );
    const audRow = hooked.at(-1) as { aud?: string } | undefined;
    expect(audRow?.aud).toBe("https://example/mcp");

    const bucketConfig = {
      region: "us-east-1",
      bucket: process.env.INVOOK_BUCKET ?? "invook",
      endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "invook",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "invooksecret",
      },
    };
    await ensureBucket(bucketConfig);
    await blobStoreContract(createBlobStore(createS3ObjectClient(bucketConfig)));
    await gateway.close();
  });
});
