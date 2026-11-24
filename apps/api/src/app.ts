// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { Hono } from "hono";
import { composition } from "./composition.js";

export function createApp(): Hono {
  const app = new Hono();
  app.get("/health", (context) => context.json({ status: "ok" }));
  return app;
}

export { composition };
