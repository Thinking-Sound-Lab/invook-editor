// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { modelPlanFromEnv } from "./cut-model.js";
import { createServiceApp } from "./services.js";

export async function start(port: number): Promise<ReturnType<typeof serve>> {
  if (process.env.INVOOK_LOCAL === "1") {
    const origin = process.env.INVOOK_ORIGIN ?? "http://127.0.0.1:3000";
    const webOrigin = process.env.INVOOK_WEB_ORIGIN ?? "http://127.0.0.1:5173";
    const previewOrigin = process.env.INVOOK_PREVIEW_ORIGIN ?? "http://127.0.0.1:5174";
    const planCut = modelPlanFromEnv(process.env);
    const app = createApp({
      dev: true,
      origin,
      webOrigin,
      previewOrigin,
      ...(planCut ? { planCut } : {}),
    });
    return serve({ fetch: app.fetch, port });
  }
  const { app } = await createServiceApp();
  return serve({ fetch: app.fetch, port });
}
