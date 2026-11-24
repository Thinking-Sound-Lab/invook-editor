// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { randomBytes } from "node:crypto";

/**
 * Decides which local processes `pnpm dev` starts. Ports that are already
 * open are left alone. A missing Docker daemon, Supabase CLI, MinIO or
 * Temporal CLI becomes a message instead of a silent skip.
 */

const rejectedUploadSecret = "local-upload-secret";

export function withDevUploadSecret(env) {
  const current = env.INVOOK_UPLOAD_SECRET;
  if (typeof current === "string" && current.length > 0 && current !== rejectedUploadSecret) {
    return env;
  }
  return {
    ...env,
    INVOOK_UPLOAD_SECRET: randomBytes(32).toString("base64url"),
  };
}

export function planLocalStack({ ports, binaries }) {
  const steps = [];
  const missing = [];
  if (!ports.postgres) {
    if (!binaries.docker) {
      missing.push(
        "Docker is not installed, so `supabase start` cannot run. Install Docker, then run pnpm dev again.",
      );
    } else if (binaries.dockerSocket === "root-only") {
      missing.push(
        "Docker is running, but this user cannot use /var/run/docker.sock, so `supabase start` cannot run. Add the user to the docker group or run `sudo chmod 666 /var/run/docker.sock`, then run pnpm dev again.",
      );
    } else if (!binaries.dockerRunning) {
      missing.push(
        "Docker is installed but the daemon is not running, so `supabase start` cannot run. On a machine without systemd, start it with `sudo dockerd`, then run pnpm dev again.",
      );
    } else if (!binaries.supabase) {
      missing.push(
        "The Supabase CLI is not on PATH, so `supabase start` cannot run. Install the CLI from https://github.com/supabase/cli/releases, then run pnpm dev again.",
      );
    } else {
      steps.push({
        name: "supabase",
        command: binaries.supabase,
        args: ["start"],
        env: {
          INVOOK_DATABASE_ADMIN_URL: "postgres://postgres:postgres@127.0.0.1:54322/postgres",
          DATABASE_URL: "postgres://invook_login:invook@127.0.0.1:54322/postgres",
        },
      });
    }
  }
  if (!ports.minio) {
    if (!binaries.minio) {
      missing.push(
        "MinIO is not on PATH, so the local bucket cannot start. Install the minio binary or set MINIO_BIN, then run pnpm dev again.",
      );
    } else {
      steps.push({
        name: "minio",
        command: binaries.minio,
        args: ["server", binaries.minioData, "--address", "127.0.0.1:9000"],
        env: { MINIO_ROOT_USER: "invook", MINIO_ROOT_PASSWORD: "invooksecret" },
      });
    }
  }
  if (!ports.temporal) {
    if (!binaries.temporal) {
      missing.push(
        "The Temporal CLI is not on PATH, so `temporal server start-dev` cannot run. Install the temporal binary, then run pnpm dev again.",
      );
    } else {
      steps.push({
        name: "temporal",
        command: binaries.temporal,
        args: [
          "server",
          "start-dev",
          "--ip",
          "127.0.0.1",
          "--port",
          "7233",
          "--ui-port",
          "8233",
          "--db-filename",
          binaries.temporalDb,
        ],
      });
    }
  }
  return { steps, missing };
}
