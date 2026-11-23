// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { createServiceApp } from "./services.js";

export async function start(port: number): Promise<ReturnType<typeof serve>> {
  const { app } = await createServiceApp();
  return serve({ fetch: app.fetch, port });
}
