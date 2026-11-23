#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { createConnection } from "node:net";

const env = {
  ...process.env,
  INVOOK_LOCAL_DB: "1",
  INVOOK_DEV: "1",
  INVOOK_ORIGIN: process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000",
  INVOOK_DATABASE_ADMIN_URL:
    process.env.INVOOK_DATABASE_ADMIN_URL ?? "postgres://postgres:postgres@127.0.0.1:5432/invook",
  DATABASE_URL: process.env.DATABASE_URL ?? "postgres://invook_login:invook@127.0.0.1:5432/invook",
  S3_ENDPOINT: process.env.S3_ENDPOINT ?? "http://127.0.0.1:9000",
  INVOOK_BUCKET: process.env.INVOOK_BUCKET ?? "invook",
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID ?? "invook",
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY ?? "invooksecret",
  AWS_REGION: process.env.AWS_REGION ?? "us-east-1",
  TEMPORAL_ADDRESS: process.env.TEMPORAL_ADDRESS ?? "127.0.0.1:7233",
  TEMPORAL_NAMESPACE: process.env.TEMPORAL_NAMESPACE ?? "default",
};

await ensurePort(
  5432,
  "Postgres is not listening on 5432. Start it with docker compose up -d postgres, or a local Postgres, then create the invook database.",
);
await ensurePort(
  9000,
  "MinIO is not listening on 9000. Start it with docker compose up -d minio, or: MINIO_ROOT_USER=invook MINIO_ROOT_PASSWORD=invooksecret minio server ./minio-data --address 127.0.0.1:9000",
);
await ensurePort(
  7233,
  "Temporal is not listening on 7233. Start it with: temporal server start-dev --ip 127.0.0.1 --port 7233 --ui-port 8233",
);

const migrate = spawn(process.execPath, ["scripts/db-migrate.mjs"], { stdio: "inherit", env });
await exitOf(migrate);

const api = spawn("pnpm", ["--filter", "@invook/api", "start"], { stdio: "inherit", env });
const worker = spawn("pnpm", ["--filter", "@invook/worker", "start"], { stdio: "inherit", env });
for (const child of [api, worker]) {
  child.on("exit", (code) => {
    if (code) {
      process.exitCode = code;
    }
  });
}

function ensurePort(port, message) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.end();
      resolve();
    });
    socket.once("error", () => {
      reject(new Error(message));
    });
  });
}

function exitOf(child) {
  return new Promise((resolve, reject) => {
    child.on("exit", (code) => (code ? reject(new Error(`exit ${code}`)) : resolve()));
  });
}
