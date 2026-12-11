// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createRemoteSupabaseVerifier } from "@invook/auth-supabase";
import type { BillingConfig, Platform } from "@invook/core";
import { createPostgresGateway, type Actor } from "@invook/db-postgres";
import { createBlobStore, createS3ObjectClient, ensureBucket } from "@invook/storage-s3";
import { createApp, type RequestActor } from "./app.js";
import { billingFromEnv } from "./billing-config.js";
import type { Logger } from "./log.js";

export interface ServiceConfig {
  readonly databaseUrl: string;
  readonly origin: string;
  readonly bucket: string;
  readonly s3Endpoint?: string;
  readonly region: string;
  /** Static keys for MinIO or another S3. Without them the AWS SDK finds its own (on ECS, the task role). */
  readonly credentials?: { readonly accessKeyId: string; readonly secretAccessKey: string };
  readonly supabaseUrl?: string;
  readonly jwksUrl?: string;
  readonly audience: string;
  readonly dev: boolean;
  readonly webOrigin?: string;
}

export function serviceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  const databaseUrl = env.DATABASE_URL ?? env.INVOOK_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set. Run pnpm dev, which starts Postgres and MinIO.");
  }
  const audience = env.INVOOK_JWT_AUDIENCE ?? env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
  return {
    databaseUrl,
    origin: env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000",
    bucket: env.INVOOK_BUCKET ?? "invook",
    ...(env.S3_ENDPOINT ? { s3Endpoint: env.S3_ENDPOINT } : {}),
    region: env.AWS_REGION ?? "us-east-1",
    ...staticCredentials(env),
    ...(env.SUPABASE_URL ? { supabaseUrl: env.SUPABASE_URL } : {}),
    ...(env.INVOOK_SUPABASE_JWKS_URL ? { jwksUrl: env.INVOOK_SUPABASE_JWKS_URL } : {}),
    audience,
    dev: env.INVOOK_DEV === "1",
    webOrigin: env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173",
  };
}

/** Keys from the environment, or MinIO's development keys when S3_ENDPOINT points at MinIO. */
function staticCredentials(env: NodeJS.ProcessEnv): Pick<ServiceConfig, "credentials"> {
  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) {
    return {
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    };
  }
  return env.S3_ENDPOINT
    ? { credentials: { accessKeyId: "invook", secretAccessKey: "invooksecret" } }
    : {};
}

/**
 * How the local API checks Supabase sign-ins (ADR 0048), when SUPABASE_URL
 * names a project: against the project's published keys, for user tokens,
 * whose audience is "authenticated".
 */
export function localSupabaseVerifier(
  env: NodeJS.ProcessEnv = process.env,
): { readonly issuer: string; readonly audience: string; readonly jwksUrl: string } | null {
  const url = env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  if (!url) {
    return null;
  }
  return {
    issuer: `${url}/auth/v1`,
    audience: env.INVOOK_JWT_AUDIENCE ?? "authenticated",
    jwksUrl: env.INVOOK_SUPABASE_JWKS_URL ?? `${url}/auth/v1/.well-known/jwks.json`,
  };
}

export async function createServiceRuntime(
  config: ServiceConfig,
  billing: BillingConfig | null = null,
): Promise<{
  openPlatform(actor: RequestActor): Platform;
  close(): Promise<void>;
}> {
  const gateway = createPostgresGateway(config.databaseUrl);
  const objectConfig = {
    region: config.region,
    bucket: config.bucket,
    ...(config.credentials ? { credentials: { ...config.credentials } } : {}),
    ...(config.s3Endpoint ? { endpoint: config.s3Endpoint, forcePathStyle: true as const } : {}),
  };
  if (config.s3Endpoint) {
    await ensureBucket(objectConfig);
  }
  const blobs = createBlobStore(createS3ObjectClient(objectConfig));
  let sequence = 0;
  const openPlatform = (actor: RequestActor): Platform => {
    const dbActor: Actor =
      actor.kind === "user" ? { kind: "user", userId: actor.userId } : { kind: "system" };
    const repositories = gateway.forActor(dbActor);
    return {
      projects: repositories.projects,
      assets: repositories.assets,
      grants: repositories.grants,
      apiKeys: repositories.apiKeys,
      pairing: repositories.pairing,
      users: repositories.users,
      subscriptions: repositories.subscriptions,
      footage: repositories.footage,
      blobs,
      billing,
      now: () => new Date().toISOString(),
      newId: (prefix) => {
        sequence += 1;
        return `${prefix}_${sequence.toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
      },
      appOrigin: config.origin,
      webOrigin: config.webOrigin ?? "http://127.0.0.1:5173",
      async describeUpload(input) {
        const uploadUrl = await blobs.presignPut({
          key: input.key,
          contentType: input.contentType,
          expiresInSeconds: 3600,
          contentLength: input.sizeBytes,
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

export async function createServiceApp(logger: Logger, env: NodeJS.ProcessEnv = process.env) {
  const config = serviceConfigFromEnv(env);
  const billing = billingFromEnv(env);
  const runtime = await createServiceRuntime(config, billing);
  const jwksUrl =
    config.jwksUrl ??
    (config.supabaseUrl ? `${config.supabaseUrl}/auth/v1/.well-known/jwks.json` : undefined);
  const issuer = config.supabaseUrl ? `${config.supabaseUrl}/auth/v1` : undefined;
  const app = createApp({
    openPlatform: runtime.openPlatform,
    logger,
    dev: config.dev,
    origin: config.origin,
    webOrigin: config.webOrigin ?? "http://127.0.0.1:5173",
    ...(issuer && jwksUrl
      ? {
          tokenVerifier: createRemoteSupabaseVerifier({
            issuer,
            audience: config.audience,
            jwksUrl,
          }),
        }
      : {}),
  });
  return { app, close: runtime.close };
}
