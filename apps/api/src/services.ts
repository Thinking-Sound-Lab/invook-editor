// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { fetchPublicUrl } from "@invook/function-fetch";
import { inspectMedia } from "@invook/function-ingest";
import { createRemoteSupabaseVerifier } from "@invook/auth-supabase";
import type { Platform } from "@invook/core";
import { createPostgresGateway, type Actor } from "@invook/db-postgres";
import { createLocalMedia } from "@invook/media-local";
import { createPgNotifyBus, createPostgresNotify } from "@invook/realtime-pg-notify";
import {
  createChromiumRenderBackend,
  createDockerRenderBackend,
  createSchematicStandInBackend,
} from "@invook/render-local";
import { createBlobStore, createS3ObjectClient, ensureBucket } from "@invook/storage-s3";
import { createTemporalEngine } from "@invook/workflow-temporal";
import { connectTemporal } from "@invook/workflow-temporal/sdk";
import type { WorkflowEngine } from "@invook/ports";
import { spawn } from "node:child_process";
import { createApp, type RequestActor } from "./app.js";
import { modelPlanFromEnv } from "./cut-model.js";
import { transcribeFromEnv } from "./cut-transcribe.js";

export interface ServiceConfig {
  readonly databaseUrl: string;
  readonly origin: string;
  readonly bucket: string;
  readonly s3Endpoint?: string;
  readonly region: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly temporalAddress?: string;
  readonly temporalNamespace: string;
  readonly temporalApiKey?: string;
  readonly supabaseUrl?: string;
  readonly jwksUrl?: string;
  readonly audience: string;
  readonly dev: boolean;
  readonly webOrigin?: string;
  readonly previewOrigin?: string;
  readonly renderBackend: "chromium" | "schematic-stand-in" | "docker";
  readonly renderCommand?: string;
}

export function serviceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  const databaseUrl = env.DATABASE_URL ?? env.INVOOK_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      "DATABASE_URL is not set. Run pnpm dev, which starts Postgres, MinIO and the Temporal development server.",
    );
  }
  const audience = env.INVOOK_JWT_AUDIENCE ?? env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
  return {
    databaseUrl,
    origin: env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000",
    bucket: env.INVOOK_BUCKET ?? "invook",
    ...(env.S3_ENDPOINT ? { s3Endpoint: env.S3_ENDPOINT } : {}),
    region: env.AWS_REGION ?? "us-east-1",
    accessKeyId: env.AWS_ACCESS_KEY_ID ?? "invook",
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY ?? "invooksecret",
    ...(env.TEMPORAL_ADDRESS ? { temporalAddress: env.TEMPORAL_ADDRESS } : {}),
    temporalNamespace: env.TEMPORAL_NAMESPACE ?? "default",
    ...(env.TEMPORAL_API_KEY ? { temporalApiKey: env.TEMPORAL_API_KEY } : {}),
    ...(env.SUPABASE_URL ? { supabaseUrl: env.SUPABASE_URL } : {}),
    ...(env.INVOOK_SUPABASE_JWKS_URL ? { jwksUrl: env.INVOOK_SUPABASE_JWKS_URL } : {}),
    audience,
    dev: env.INVOOK_DEV === "1",
    webOrigin: env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173",
    previewOrigin: env.INVOOK_PREVIEW_ORIGIN ?? "http://127.0.0.1:5174",
    renderBackend:
      env.INVOOK_RENDER_BACKEND === "schematic-stand-in"
        ? "schematic-stand-in"
        : env.INVOOK_RENDER_BACKEND === "docker"
          ? "docker"
          : "chromium",
    ...(env.INVOOK_RENDER_COMMAND ? { renderCommand: env.INVOOK_RENDER_COMMAND } : {}),
  };
}

export async function createServiceRuntime(config: ServiceConfig): Promise<{
  openPlatform(actor: RequestActor): Platform;
  close(): Promise<void>;
}> {
  const gateway = createPostgresGateway(config.databaseUrl);
  const objectConfig = {
    region: config.region,
    bucket: config.bucket,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
    ...(config.s3Endpoint ? { endpoint: config.s3Endpoint, forcePathStyle: true as const } : {}),
  };
  if (config.s3Endpoint) {
    await ensureBucket(objectConfig);
  }
  const blobs = createBlobStore(createS3ObjectClient(objectConfig));
  const workflows: WorkflowEngine = config.temporalAddress
    ? createTemporalEngine(
        await connectTemporal({
          address: config.temporalAddress,
          namespace: config.temporalNamespace,
          ...(config.temporalApiKey ? { apiKey: config.temporalApiKey } : {}),
        }),
      )
    : {
        async start() {
          throw new Error("TEMPORAL_ADDRESS is not set. Run pnpm dev.");
        },
        async cancel() {
          throw new Error("TEMPORAL_ADDRESS is not set. Run pnpm dev.");
        },
        async status() {
          return "unknown" as const;
        },
      };
  const render =
    config.renderBackend === "docker"
      ? createDockerRenderBackend({
          command: config.renderCommand ?? "invook-render",
          spawn: spawnCommand,
        })
      : config.renderBackend === "schematic-stand-in"
        ? createSchematicStandInBackend()
        : createChromiumRenderBackend();
  const media = createLocalMedia({
    ingest: async (input) => inspectMedia(input),
    fetchUrl: (input) => fetchPublicUrl(input.url, input.maxBytes),
  });
  const realtime = createPgNotifyBus(createPostgresNotify(config.databaseUrl));
  let sequence = 0;
  const openPlatform = (actor: RequestActor): Platform => {
    const dbActor: Actor =
      actor.kind === "user" ? { kind: "user", userId: actor.userId } : { kind: "system" };
    return {
      ...gateway.forActor(dbActor),
      blobs,
      workflows,
      render,
      media,
      realtime,
      now: () => new Date().toISOString(),
      newId: (prefix) => {
        sequence += 1;
        return `${prefix}_${sequence.toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
      },
      appOrigin: config.origin,
      previewPageOrigin: config.webOrigin ?? "http://127.0.0.1:5173",
      renderEngine: config.renderBackend,
      async describeUpload(input) {
        const uploadUrl = await blobs.presignPut({
          key: input.key,
          contentType: input.contentType,
          expiresInSeconds: 3600,
        });
        return {
          uploadUrl,
          expiresAt: new Date(Date.now() + 3600_000).toISOString(),
        };
      },
    };
  };
  return { openPlatform, close: () => gateway.close() };
}

export async function createServiceApp(env: NodeJS.ProcessEnv = process.env) {
  const config = serviceConfigFromEnv(env);
  const runtime = await createServiceRuntime(config);
  const jwksUrl =
    config.jwksUrl ??
    (config.supabaseUrl ? `${config.supabaseUrl}/auth/v1/.well-known/jwks.json` : undefined);
  const issuer = config.supabaseUrl ? `${config.supabaseUrl}/auth/v1` : undefined;
  const planCut = modelPlanFromEnv(env);
  const transcribe = transcribeFromEnv(env);
  const app = createApp({
    openPlatform: runtime.openPlatform,
    dev: config.dev,
    origin: config.origin,
    webOrigin: config.webOrigin ?? "http://127.0.0.1:5173",
    previewOrigin: config.previewOrigin ?? "http://127.0.0.1:5174",
    ...(planCut ? { planCut } : {}),
    ...(transcribe ? { transcribe } : {}),
    ...(issuer && jwksUrl
      ? {
          tokenVerifier: createRemoteSupabaseVerifier({
            issuer,
            audience: config.audience,
            jwksUrl,
          }),
          authorizationServers: [config.supabaseUrl ?? issuer],
        }
      : {}),
  });
  return { app, close: runtime.close };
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
