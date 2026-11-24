// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { streamSSE } from "hono/streaming";
import type { Hono } from "hono";
import { openPreview, previewSnapshot, revisionPatch, type Platform } from "@invook/core";

type PreviewActor =
  { readonly kind: "system" } | { readonly kind: "user"; readonly userId: string };

/** Stay inside CloudFront and load-balancer idle timeouts. */
export const PREVIEW_HEARTBEAT_MS = 15_000;

export function mountPreviewRoutes(
  app: Hono,
  options: {
    use(actor: PreviewActor): Platform;
    heartbeatMs?: number;
  },
): void {
  const heartbeatMs = options.heartbeatMs ?? PREVIEW_HEARTBEAT_MS;

  app.get("/v1/projects/:projectId/preview", async (context) => {
    const opened = await authorize(options.use, context.req.param("projectId"), context.req.raw);
    if (!opened) {
      return context.json(
        { error: { code: "E_UNAUTHORIZED", message: "Sign in or send a preview token" } },
        401,
      );
    }
    return context.json(await previewSnapshot(opened.platform, opened.projectId));
  });

  app.get("/v1/projects/:projectId/events", async (context) => {
    const projectId = context.req.param("projectId");
    const opened = await authorize(options.use, projectId, context.req.raw);
    if (!opened) {
      return context.json(
        { error: { code: "E_UNAUTHORIZED", message: "Sign in or send a preview token" } },
        401,
      );
    }
    const after = Number(context.req.query("after") ?? "-1");
    const startAfter = Number.isInteger(after) && after >= -1 ? after : -1;
    const platform = opened.platform;
    return streamSSE(context, async (stream) => {
      let last = startAfter;
      let closed = false;
      const queued: number[] = [];
      const waiters: ((revision: number) => void)[] = [];
      stream.onAbort(() => {
        closed = true;
        for (const waiter of waiters.splice(0)) {
          waiter(-1);
        }
      });
      const unsubscribe = await platform.realtime.subscribe(`project:${projectId}`, (payload) => {
        const revision = revisionOf(payload);
        if (revision === null) {
          return;
        }
        const waiter = waiters.shift();
        if (waiter) {
          waiter(revision);
        } else {
          queued.push(revision);
        }
      });

      async function sendThrough(revision: number): Promise<void> {
        for (let current = last + 1; current <= revision; current += 1) {
          const patch = await revisionPatch(platform, projectId, current);
          if (!patch) {
            last = current;
            continue;
          }
          await stream.writeSSE({
            id: String(patch.revision),
            event: "patch",
            data: JSON.stringify(patch),
          });
          last = patch.revision;
        }
      }

      try {
        const snapshot = await previewSnapshot(platform, projectId);
        await sendThrough(snapshot.revision);
        await stream.writeSSE({
          event: "hello",
          data: JSON.stringify({ revision: snapshot.revision }),
        });
        while (!closed) {
          const signal = await nextSignal();
          if (closed || signal.kind === "close") {
            break;
          }
          if (signal.kind === "beat") {
            await stream.writeSSE({
              event: "heartbeat",
              data: JSON.stringify({ revision: last }),
            });
            continue;
          }
          await sendThrough(signal.revision);
        }
      } finally {
        await unsubscribe();
      }

      function nextSignal(): Promise<
        { kind: "revision"; revision: number } | { kind: "beat" } | { kind: "close" }
      > {
        const pending = queued.shift();
        if (pending !== undefined) {
          return Promise.resolve(
            pending < 0 ? { kind: "close" } : { kind: "revision", revision: pending },
          );
        }
        return new Promise((resolve) => {
          const timer = setTimeout(() => {
            const index = waiters.indexOf(onRevision);
            if (index >= 0) {
              waiters.splice(index, 1);
            }
            resolve({ kind: "beat" });
          }, heartbeatMs);
          const onRevision = (revision: number): void => {
            clearTimeout(timer);
            resolve(revision < 0 ? { kind: "close" } : { kind: "revision", revision });
          };
          waiters.push(onRevision);
        });
      }
    });
  });
}

async function authorize(
  use: (actor: PreviewActor) => Platform,
  projectId: string,
  request: Request,
): Promise<{ platform: Platform; projectId: string } | null> {
  const header = request.headers.get("authorization");
  const bearer = header?.startsWith("Bearer ") ? header.slice(7) : null;
  const url = new URL(request.url);
  const shareToken = url.searchParams.get("token");
  const gate = use({ kind: "system" });
  const viewer = await openPreview(gate, { projectId, bearer, shareToken });
  if (!viewer) {
    return null;
  }
  if (viewer.kind === "owner") {
    return { platform: use({ kind: "user", userId: viewer.principal.userId }), projectId };
  }
  return { platform: gate, projectId };
}

function revisionOf(payload: unknown): number | null {
  if (typeof payload !== "object" || payload === null || !("revision" in payload)) {
    return null;
  }
  const revision = payload.revision;
  return typeof revision === "number" && Number.isInteger(revision) ? revision : null;
}
