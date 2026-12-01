#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * The quickest local loop: no Docker, Supabase or MinIO. The API keeps
 * projects and uploads in memory (a restart forgets them) and the web app runs
 * in Next.js dev mode. Keys such as OPENAI_API_KEY are read from `.env` in the
 * repository root when it exists; that file is git-ignored.
 */

import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = resolve(root, ".env");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
  console.log("Read keys from .env");
}

const apiPort = Number(process.env.PORT ?? 3000);
const webPort = await freePort(Number(process.env.WEB_PORT ?? 5173));
const origin = `http://127.0.0.1:${apiPort}`;
const webOrigin = `http://127.0.0.1:${webPort}`;

if (!process.env.INVOOK_FFMPEG && spawnSync("ffmpeg", ["-version"]).status !== 0) {
  console.warn(
    "ffmpeg was not found. Install it (brew install ffmpeg) or set INVOOK_FFMPEG to a binary; cutting needs it.",
  );
}
const keys = ["DEEPGRAM_API_KEY", "OPENAI_API_KEY"].filter((name) => process.env[name]?.trim());
console.log(
  keys.length > 0
    ? `Word times from: ${keys[0]}`
    : "No DEEPGRAM_API_KEY or OPENAI_API_KEY is set, so the rough cut works from the sound level only.",
);

const build = spawnSync(
  "pnpm",
  ["exec", "turbo", "run", "build", "--filter=@invook/api...", "--output-logs=errors-only"],
  { cwd: root, stdio: "inherit", env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1" } },
);
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const env = {
  ...process.env,
  INVOOK_LOCAL: "1",
  INVOOK_DEV: "1",
  INVOOK_UPLOAD_SECRET: process.env.INVOOK_UPLOAD_SECRET ?? randomBytes(32).toString("base64url"),
  PORT: String(apiPort),
  INVOOK_ORIGIN: origin,
  INVOOK_WEB_ORIGIN: webOrigin,
  NEXT_PUBLIC_INVOOK_ORIGIN: origin,
  NEXT_TELEMETRY_DISABLED: "1",
};
// INVOOK_WEB=start serves a production build instead of dev mode, for places
// where dev mode cannot watch files (some sandboxes and containers).
const webMode = process.env.INVOOK_WEB === "start" ? "start" : "dev";
if (webMode === "start") {
  const web = spawnSync("pnpm", ["--filter", "@invook/web", "exec", "next", "build"], {
    cwd: root,
    stdio: "inherit",
    env,
  });
  if (web.status !== 0) {
    process.exit(web.status ?? 1);
  }
}
const children = [
  spawn("node", ["apps/api/dist/bin.js"], { cwd: root, stdio: "inherit", env }),
  spawn(
    "pnpm",
    ["--filter", "@invook/web", "exec", "next", webMode, "-H", "127.0.0.1", "-p", String(webPort)],
    { cwd: root, stdio: "inherit", env },
  ),
];
console.log(`\nAPI ${origin}\nWeb ${webOrigin}\n`);

const stop = () => {
  for (const child of children) {
    child.kill("SIGTERM");
  }
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
for (const child of children) {
  child.on("exit", (code) => {
    if (code) {
      process.exitCode = code;
    }
    stop();
  });
}

function freePort(start) {
  return new Promise((resolvePort) => {
    const server = createServer();
    server.once("error", () => resolvePort(freePort(start + 1)));
    server.listen(start, "127.0.0.1", () => {
      server.close(() => resolvePort(start));
    });
  });
}
