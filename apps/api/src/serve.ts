// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { createRemoteSupabaseVerifier } from "@invook/auth-supabase";
import { createApp } from "./app.js";
import { jsonLogger, writeToProcess } from "./log.js";
import { createServiceApp, localSupabaseVerifier } from "./services.js";

export function listenOptions(
  port: number,
  env: { readonly INVOOK_DEV?: string } = process.env,
): { readonly hostname?: string; readonly port: number } {
  if (env.INVOOK_DEV === "1") {
    return { hostname: "127.0.0.1", port };
  }
  return { port };
}

export async function start(port: number): Promise<ReturnType<typeof serve>> {
  const logger = jsonLogger(writeToProcess, () => new Date());
  if (process.env.INVOOK_LOCAL === "1") {
    const origin = process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
    const webOrigin = process.env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173";
    // With SUPABASE_URL set, people can also sign in with Supabase (Google, email).
    const supabase = localSupabaseVerifier();
    const app = createApp({
      dev: true,
      origin,
      webOrigin,
      logger,
      ...(supabase ? { tokenVerifier: createRemoteSupabaseVerifier(supabase) } : {}),
    });
    logger.info("api.listening", { port, mode: "local" });
    return serve({ fetch: app.fetch, port });
  }
  const { app } = await createServiceApp(logger);
  logger.info("api.listening", { port, mode: "hosted" });
  return serve({ fetch: app.fetch, ...listenOptions(port) });
}
