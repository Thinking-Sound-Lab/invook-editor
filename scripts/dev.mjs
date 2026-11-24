#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from "node:child_process";
import { createConnection } from "node:net";
import { access } from "node:fs/promises";
import { planLocalStack, withDevUploadSecret } from "./local-stack.mjs";

const env = withDevUploadSecret({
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
});

const binaries = {
  docker: await which("docker"),
  dockerRunning: false,
  supabase: await which("supabase"),
  minio: process.env.MINIO_BIN ?? (await which("minio")),
  minioData: process.env.MINIO_DATA ?? ".minio-data",
  temporal: await which("temporal"),
  temporalDb: process.env.TEMPORAL_DB ?? ".temporal.db",
};
if (binaries.docker) {
  binaries.dockerRunning = await commandOk(binaries.docker, ["info"]);
  if (!binaries.dockerRunning && (await commandOk("sudo", ["-n", "docker", "info"]))) {
    binaries.dockerSocket = "root-only";
  }
}
const ports = {
  postgres: (await portOpen(5432)) || (await portOpen(54322)),
  minio: await portOpen(9000),
  temporal: await portOpen(7233),
};
const plan = planLocalStack({ ports, binaries });
if (plan.missing.length > 0) {
  for (const message of plan.missing) {
    console.error(message);
  }
  process.exit(1);
}
const children = [];
for (const step of plan.steps) {
  console.log(`Starting ${step.name}...`);
  Object.assign(env, step.env);
  const child = spawn(step.command, step.args, {
    stdio: "inherit",
    env: { ...env, ...step.env },
    detached: false,
  });
  children.push(child);
}
if (plan.steps.some((step) => step.name === "supabase")) {
  await waitFor(() => portOpen(54322), "supabase start");
}
if (plan.steps.some((step) => step.name === "minio")) {
  await waitFor(() => portOpen(9000), "MinIO");
}
if (plan.steps.some((step) => step.name === "temporal")) {
  await waitFor(() => portOpen(7233), "temporal server start-dev");
}

const migrate = spawn(process.execPath, ["scripts/db-migrate.mjs"], { stdio: "inherit", env });
await exitOf(migrate);

const api = spawn("pnpm", ["--filter", "@invook/api", "start"], { stdio: "inherit", env });
const worker = spawn("pnpm", ["--filter", "@invook/worker", "start"], { stdio: "inherit", env });
for (const child of [...children, api, worker]) {
  child.on("exit", (code) => {
    if (code) {
      process.exitCode = code;
    }
  });
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.end();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });
}

function which(command) {
  return new Promise((resolve) => {
    const child = spawn("which", [command], { stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.on("close", (code) => resolve(code === 0 ? output.trim() : undefined));
    child.on("error", () => resolve(undefined));
  });
}

function commandOk(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: "ignore" });
    child.on("close", (code) => resolve(code === 0));
    child.on("error", () => resolve(false));
  });
}

async function waitFor(ready, name) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    if (await ready()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`${name} did not open its port.`);
}

function exitOf(child) {
  return new Promise((resolve, reject) => {
    child.on("exit", (code) => (code ? reject(new Error(`exit ${code}`)) : resolve()));
  });
}

await access("scripts/db-migrate.mjs");
