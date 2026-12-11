// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Context, MiddlewareHandler } from "hono";
import { v4 as uuidv4 } from "uuid";
import { elapsed, type LogFields, type Logger } from "./log.js";

declare module "hono" {
  interface ContextVariableMap {
    /** A UUID for the request, on its request line and on any error line it causes. */
    requestId: string;
  }
}

/**
 * The path as logged. A query string never is, because signed links keep
 * their tokens there. A pairing code is a secret until the CLI collects its
 * key with it, so it is left out too.
 */
export function loggedPath(path: string): string {
  return path.replace(/^\/v1\/pairing\/[^/]+/, "/v1/pairing/:code");
}

/** Which request a line is about: its id, method and logged path. */
export function requestFields(context: Context): LogFields {
  return {
    requestId: context.get("requestId"),
    method: context.req.method,
    path: loggedPath(context.req.path),
  };
}

/**
 * One line per request, except the load balancer's health checks that pass.
 * `ms` runs until the response starts: a video's bytes keep streaming after.
 */
export function requestLog(log: Logger): MiddlewareHandler {
  return async (context, next) => {
    context.set("requestId", uuidv4());
    const started = performance.now();
    await next();
    const status = context.res.status;
    if (context.req.path === "/health" && status === 200) {
      return;
    }
    const length = context.res.headers.get("content-length");
    const fields: LogFields = {
      ...requestFields(context),
      status,
      ms: elapsed(started),
      bytes: length === null ? undefined : Number(length),
      // The part of a video the player asked for, when it asked for one.
      range: context.req.header("range"),
      // The load balancer's own request id, to match a line with its logs.
      trace: context.req.header("x-amzn-trace-id"),
    };
    if (status >= 500) {
      log.error("request", fields);
    } else {
      log.info("request", fields);
    }
  };
}
