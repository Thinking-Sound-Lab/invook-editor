// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { fetchPublicUrl } from "@invook/function-fetch";
import { inspectMedia } from "@invook/function-ingest";
import { createLocalMedia } from "@invook/media-local";
import { runJob, type Platform } from "@invook/core";
import { createPostgresGateway } from "@invook/db-postgres";
import {
  createChromiumRenderBackend,
  createDockerRenderBackend,
  createSchematicStandInBackend,
} from "@invook/render-local";
import { createBlobStore, createS3ObjectClient } from "@invook/storage-s3";
import { spawn } from "node:child_process";
import { main } from "./index.js";

/**
 * Connects the worker when TEMPORAL_ADDRESS is set. Without it, the process
 * reports that it is not configured and does not open a network connection.
 */
export async function startFromEnv(): Promise<void> {
  const address = process.env.TEMPORAL_ADDRESS;
  if (!address || !process.env.DATABASE_URL || !process.env.INVOOK_BUCKET) {
    console.log(JSON.stringify(main()));
    return;
  }
  const databaseUrl = process.env.DATABASE_URL;
  const bucket = process.env.INVOOK_BUCKET;
  const gateway = createPostgresGateway(databaseUrl);
  const blobs = createBlobStore(
    createS3ObjectClient({
      region: process.env.AWS_REGION ?? "us-east-1",
      bucket,
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID ?? "invook",
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY ?? "invooksecret",
      },
      ...(process.env.S3_ENDPOINT
        ? { endpoint: process.env.S3_ENDPOINT, forcePathStyle: true }
        : {}),
    }),
  );
  const renderBackend = process.env.INVOOK_RENDER_BACKEND;
  const render =
    renderBackend === "docker"
      ? createDockerRenderBackend({
          command: process.env.INVOOK_RENDER_COMMAND ?? "invook-render",
          spawn: spawnCommand,
        })
      : renderBackend === "schematic-stand-in"
        ? createSchematicStandInBackend()
        : createChromiumRenderBackend();
  const platform: Platform = {
    ...gateway.forActor({ kind: "system" }),
    blobs,
    render,
    media: createLocalMedia({
      ingest: async (input) => inspectMedia(input),
      fetchUrl: (input) => fetchPublicUrl(input.url, input.maxBytes),
    }),
    workflows: {
      async start() {
        throw new Error("An activity does not start another workflow");
      },
      async cancel() {},
      async status() {
        return "unknown";
      },
    },
    realtime: {
      async publish() {},
      async subscribe() {
        return async () => {};
      },
    },
    now: () => new Date().toISOString(),
    newId: (prefix) => `${prefix}_${crypto.randomUUID()}`,
    appOrigin: process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000",
    renderEngine:
      renderBackend === "docker"
        ? "docker"
        : renderBackend === "schematic-stand-in"
          ? "schematic-stand-in"
          : "chromium",
    async describeUpload() {
      throw new Error("The worker does not sign uploads");
    },
  };
  const { startTemporalWorker } = await import("@invook/workflow-temporal/host");
  await startTemporalWorker({
    address,
    namespace: process.env.TEMPORAL_NAMESPACE ?? "default",
    ...(process.env.TEMPORAL_API_KEY ? { apiKey: process.env.TEMPORAL_API_KEY } : {}),
    activities: {
      ingestAsset: (id) => runJob(platform, { kind: "ingest", id }),
      fetchAsset: (id) => runJob(platform, { kind: "import-url", id }),
      renderProject: (id) => runJob(platform, { kind: "render", id }),
      cancelRender: async (id) => {
        const render = await platform.renders.get(id);
        if (!render || render.status === "completed" || render.status === "failed") {
          return;
        }
        await platform.renders.update(id, { status: "cancelled", updatedAt: platform.now() });
      },
    },
  });
}

function spawnCommand(command: string, args: readonly string[], stdin: Uint8Array) {
  return new Promise<{ code: number; stdout: Uint8Array; stderr: string }>((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: ["pipe", "pipe", "pipe"] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code: code ?? 1,
        stdout: Buffer.concat(stdout),
        stderr: Buffer.concat(stderr).toString(),
      });
    });
    child.stdin.end(stdin);
  });
}
