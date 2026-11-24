// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { serve } from "@hono/node-server";
import { createApp } from "./app.js";

export function start(port: number): ReturnType<typeof serve> {
  return serve({ fetch: createApp().fetch, port });
}
