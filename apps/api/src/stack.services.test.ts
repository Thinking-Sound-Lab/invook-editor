// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { execSql, createPostgresGateway } from "@invook/db-postgres";
import { createProjectDocument } from "@invook/schema";
import { runJob } from "@invook/core";
import { createPgNotifyBus, createPostgresNotify } from "@invook/realtime-pg-notify";
import { createBlobStore, createS3ObjectClient, ensureBucket } from "@invook/storage-s3";
import {
  assetAndRenderContract,
  blobStoreContract,
  encodeRgbPng,
  projectRepoContract,
  realtimeBusContract,
  workflowEngineContract,
} from "@invook/testing";
import { createTemporalEngine } from "@invook/workflow-temporal";
import { createTemporalWorker } from "@invook/workflow-temporal/host";
import { connectTemporal } from "@invook/workflow-temporal/sdk";
import { describe, expect, it } from "vitest";
import { createApp } from "./app.js";
import { createServiceRuntime } from "./services.js";

const adminUrl = process.env.INVOOK_DATABASE_ADMIN_URL;
const databaseUrl = process.env.INVOOK_DATABASE_URL;
const endpoint = process.env.S3_ENDPOINT;
const temporalAddress = process.env.TEMPORAL_ADDRESS;
const enabled = Boolean(adminUrl && databaseUrl && endpoint && temporalAddress);

const migration = readFileSync(
  fileURLToPath(
    new URL("../../../supabase/migrations/20261123120000_platform.sql", import.meta.url),
  ),
  "utf8",
);
const workflowsPath = fileURLToPath(
  new URL("../../../packages/adapters/workflow-temporal/dist/workflows.js", import.meta.url),
);

describe.skipIf(!enabled)("Postgres, MinIO and Temporal", () => {
  it("runs the contract suites, the access-token hook, ingest, URL import and the agent loop", async () => {
    if (!adminUrl || !databaseUrl || !endpoint || !temporalAddress) {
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
    const blobs = createBlobStore(createS3ObjectClient(bucketConfig));
    await blobStoreContract(blobs);
    const bus = createPgNotifyBus(createPostgresNotify(databaseUrl));
    await realtimeBusContract(bus);

    const prefix = `t${Date.now().toString(36)}`;
    const temporal = createTemporalEngine(
      await connectTemporal({ address: temporalAddress, namespace: "default" }),
    );
    const engine = {
      start: (job: { kind: "ingest" | "import-url" | "render" | "transcribe"; id: string }) =>
        temporal.start({ ...job, id: `${prefix}-${job.id}` }),
      cancel: (job: { kind: "ingest" | "import-url" | "render" | "transcribe"; id: string }) =>
        temporal.cancel({ ...job, id: `${prefix}-${job.id}` }),
      status: async (job: {
        kind: "ingest" | "import-url" | "render" | "transcribe";
        id: string;
      }) => {
        if (job.id === "missing") {
          return temporal.status({ ...job, id: `${prefix}-${job.id}` });
        }
        let last = await temporal.status({ ...job, id: `${prefix}-${job.id}` });
        for (
          let attempt = 0;
          attempt < 40 && (last === "running" || last === "unknown");
          attempt += 1
        ) {
          await delay(100);
          last = await temporal.status({ ...job, id: `${prefix}-${job.id}` });
        }
        return last;
      },
    };
    let released = false;
    let releaseRender: (() => void) | undefined;
    const contractWorker = await createTemporalWorker({
      address: temporalAddress,
      namespace: "default",
      workflowsPath,
      activities: {
        async ingestAsset() {},
        async fetchAsset() {},
        renderProject: () =>
          new Promise<void>((resolve) => {
            if (released) {
              resolve();
              return;
            }
            releaseRender = () => resolve();
          }),
        async cancelRender() {
          released = true;
          releaseRender?.();
        },
      },
    });
    const contractRun = contractWorker.run();
    try {
      await workflowEngineContract(engine);
    } finally {
      contractWorker.shutdown();
      await contractRun;
    }

    let frames = 0;
    let stop = false;
    const cancelWorker = await createTemporalWorker({
      address: temporalAddress,
      namespace: "default",
      workflowsPath,
      activities: {
        async ingestAsset() {},
        async fetchAsset() {},
        async renderProject() {
          while (!stop && frames < 400) {
            frames += 1;
            await delay(15);
          }
        },
        async cancelRender() {
          stop = true;
        },
      },
    });
    const cancelRun = cancelWorker.run();
    try {
      await engine.start({ kind: "render", id: "slow" });
      const armed = Date.now() + 5_000;
      while (frames < 5 && Date.now() < armed) {
        await delay(20);
      }
      expect(frames).toBeGreaterThan(0);
      const cancelStarted = Date.now();
      await engine.cancel({ kind: "render", id: "slow" });
      const cancelMs = Date.now() - cancelStarted;
      const settle = Date.now() + 5_000;
      let previous = frames;
      while (Date.now() < settle) {
        await delay(40);
        if (frames === previous) {
          break;
        }
        previous = frames;
      }
      expect(cancelMs).toBeLessThan(10_000);
      expect(frames).toBeLessThan(400);
      expect(await engine.status({ kind: "render", id: "slow" })).toBe("cancelled");
    } finally {
      stop = true;
      cancelWorker.shutdown();
      await cancelRun;
    }

    const runtime = await createServiceRuntime({
      databaseUrl,
      origin: "http://127.0.0.1:3000",
      bucket: process.env.INVOOK_BUCKET ?? "invook",
      s3Endpoint: endpoint,
      region: "us-east-1",
      accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "invook",
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "invooksecret",
      temporalAddress,
      temporalNamespace: "default",
      audience: "http://127.0.0.1:3000",
      dev: true,
      renderBackend: "schematic-stand-in",
    });
    const workerPlatform = runtime.openPlatform({ kind: "system" });
    const worker = await createTemporalWorker({
      address: temporalAddress,
      namespace: "default",
      workflowsPath,
      activities: {
        ingestAsset: (id) => runJob(workerPlatform, { kind: "ingest", id }),
        fetchAsset: (id) => runJob(workerPlatform, { kind: "import-url", id }),
        renderProject: (id) => runJob(workerPlatform, { kind: "render", id }),
        cancelRender: async (id) => {
          const render = await workerPlatform.renders.get(id);
          if (!render || render.status === "completed" || render.status === "failed") {
            return;
          }
          await workerPlatform.renders.update(id, {
            status: "cancelled",
            updatedAt: new Date().toISOString(),
          });
        },
      },
    });
    const workerRun = worker.run();
    try {
      const now = new Date().toISOString();
      const projectId = "prj_live";
      await workerPlatform.projects.insert({
        id: projectId,
        ownerId: "user_live",
        name: "Live",
        document: createProjectDocument({ id: projectId, width: 320, height: 180 }),
        createdAt: now,
        updatedAt: now,
      });
      const png = encodeRgbPng(2, 2, () => [10, 20, 30]);
      await workerPlatform.assets.insert({
        id: "ast_live",
        projectId,
        ownerId: "user_live",
        kind: "image",
        status: "uploading",
        filename: "dot.png",
        contentType: "image/png",
        sizeBytes: png.byteLength,
        durationFrames: null,
        width: null,
        height: null,
        hasAudio: false,
        hasAlpha: false,
        fps: null,
        frameCount: null,
        originalKey: "media/ast_live",
        proxyKey: null,
        thumbnailKeys: [],
        sourceUrl: null,
        attribution: null,
        error: null,
        createdAt: now,
        updatedAt: now,
      });
      await workerPlatform.blobs.put("media/ast_live", png, "image/png");
      await workerPlatform.workflows.start({ kind: "ingest", id: "ast_live" });
      const ingested = await waitFor(
        async () => workerPlatform.assets.get("ast_live"),
        (asset) => asset?.status === "ready" || asset?.status === "failed",
      );
      expect(ingested?.status).toBe("ready");

      await workerPlatform.assets.insert({
        id: "ast_url",
        projectId,
        ownerId: "user_live",
        kind: "image",
        status: "uploading",
        filename: "remote.bin",
        contentType: "application/octet-stream",
        sizeBytes: 0,
        durationFrames: null,
        width: null,
        height: null,
        hasAudio: false,
        hasAlpha: false,
        fps: null,
        frameCount: null,
        originalKey: "media/ast_url",
        proxyKey: null,
        thumbnailKeys: [],
        sourceUrl: "https://example.com/",
        attribution: "example.com",
        error: null,
        createdAt: now,
        updatedAt: now,
      });
      await workerPlatform.workflows.start({ kind: "import-url", id: "ast_url" });
      const imported = await waitFor(
        async () => workerPlatform.assets.get("ast_url"),
        (asset) => asset?.status === "ready" || asset?.status === "failed",
      );
      expect(imported?.status === "ready" || imported?.status === "failed").toBe(true);
      expect(await workerPlatform.workflows.status({ kind: "import-url", id: "ast_url" })).toBe(
        "completed",
      );

      const app = createApp({
        openPlatform: runtime.openPlatform,
        dev: true,
        origin: "http://127.0.0.1:3000",
      });
      const keyA = (await (
        await app.request("/v1/dev/keys", {
          method: "POST",
          body: JSON.stringify({ email: "a@example.com" }),
        })
      ).json()) as { token: string; userId: string };
      const keyB = (await (
        await app.request("/v1/dev/keys", {
          method: "POST",
          body: JSON.stringify({ email: "b@example.com" }),
        })
      ).json()) as { token: string };
      const created = await app.request("/v1/projects", {
        method: "POST",
        headers: { authorization: `Bearer ${keyA.token}`, "content-type": "application/json" },
        body: JSON.stringify({ name: "Thirty", width: 320, height: 180, fps: 30 }),
      });
      expect(created.status).toBe(200);
      const project = (await created.json()) as { projectId: string };
      expect(
        (
          await app.request(`/v1/projects/${project.projectId}`, {
            headers: { authorization: `Bearer ${keyB.token}` },
          })
        ).status,
      ).toBe(404);
      const edited = await app.request(`/v1/projects/${project.projectId}/ops`, {
        method: "POST",
        headers: { authorization: `Bearer ${keyA.token}`, "content-type": "application/json" },
        body: JSON.stringify({
          ops: [
            { op: "addTrack", id: "v1", kind: "video" },
            {
              op: "addClip",
              trackId: "v1",
              clip: { type: "text", text: "Thirty", start: 0, duration: 30 },
            },
          ],
        }),
      });
      expect(edited.status).toBe(200);
      const frames = await app.request(`/v1/projects/${project.projectId}/frames`, {
        method: "POST",
        headers: { authorization: `Bearer ${keyA.token}`, "content-type": "application/json" },
        body: JSON.stringify({ times: [0, 15, 29], width: 16 }),
      });
      expect(frames.status).toBe(200);
      const pictured = (await frames.json()) as { frames: { base64: string }[] };
      expect(new Set(pictured.frames.map((frame) => frame.base64)).size).toBe(3);
      const started = await app.request(`/v1/projects/${project.projectId}/renders`, {
        method: "POST",
        headers: { authorization: `Bearer ${keyA.token}`, "content-type": "application/json" },
        body: JSON.stringify({ preset: "draft" }),
      });
      expect(started.status).toBe(200);
      const render = (await started.json()) as { renderId: string };
      const finished = await waitFor(
        async () => {
          const response = await app.request(`/v1/renders/${render.renderId}`, {
            headers: { authorization: `Bearer ${keyA.token}` },
          });
          return response.json() as Promise<{ status: string; engine: string }>;
        },
        (row) => row.status === "completed" || row.status === "failed",
      );
      expect(finished).toMatchObject({ status: "completed", engine: "schematic-stand-in" });
      expect(keyA.userId).toBeTruthy();
    } finally {
      worker.shutdown();
      await workerRun;
      await runtime.close();
      await gateway.close();
    }
  }, 180_000);
});

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  let last = await read();
  for (let attempt = 0; attempt < 50 && !done(last); attempt += 1) {
    await delay(200);
    last = await read();
  }
  return last;
}
