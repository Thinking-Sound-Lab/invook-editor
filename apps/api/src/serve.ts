// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { createServiceApp } from "./services.js";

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
  const { app } = await createServiceApp();
  return serve({ fetch: app.fetch, ...listenOptions(port) });
}
