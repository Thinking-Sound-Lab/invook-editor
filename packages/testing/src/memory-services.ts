// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  IdentityDirectory,
  JobRef,
  JobStatus,
  MediaFunctions,
  RealtimeBus,
  RenderBackend,
  TokenVerifier,
  WorkflowEngine,
} from "@invook/ports";
import { encodeRgbPng } from "./png.js";

export function createFixedUserVerifier(input: {
  readonly token: string;
  readonly userId: string;
  readonly email: string | null;
  readonly clientId: string | null;
  readonly audience: string;
}): TokenVerifier {
  return {
    async verify(token) {
      if (token !== input.token) {
        return null;
      }
      return {
        userId: input.userId,
        email: input.email,
        clientId: input.clientId,
        audience: input.audience,
        expiresAt: "2099-01-01T00:00:00.000Z",
      };
    },
  };
}

export function createFixedDirectory(input: {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
}): IdentityDirectory {
  return {
    async getUser(userId) {
      if (userId !== input.id) {
        return null;
      }
      return input;
    },
  };
}

export function createMemoryWorkflowEngine(options?: {
  readonly onStart?: (job: JobRef) => Promise<void>;
  /** When true, start() returns as soon as the job is accepted. The handler still runs. */
  readonly background?: boolean;
}): WorkflowEngine {
  const jobs = new Map<string, JobStatus>();
  const keyOf = (job: JobRef) => `${job.kind}:${job.id}`;
  const run = (key: string, job: JobRef) => {
    const task = (async () => {
      try {
        await options?.onStart?.(job);
        if (jobs.get(key) === "running") {
          jobs.set(key, "completed");
        }
      } catch {
        if (jobs.get(key) === "running") {
          jobs.set(key, "failed");
        }
      }
    })();
    return task;
  };
  return {
    async start(job) {
      const key = keyOf(job);
      if (jobs.has(key)) {
        return;
      }
      jobs.set(key, "running");
      const task = run(key, job);
      if (!options?.background) {
        await task;
      }
    },
    async cancel(job) {
      jobs.set(keyOf(job), "cancelled");
    },
    async status(job) {
      return jobs.get(keyOf(job)) ?? "unknown";
    },
  };
}

export function createMemoryRenderBackend(): RenderBackend {
  return {
    async renderStill(input) {
      const color = (input.frame * 17 + input.document.revision * 13) % 256;
      return {
        contentType: "image/png",
        bytes: encodeRgbPng(2, 2, () => [color, 40, 80]),
      };
    },
    async renderChunk(input) {
      return {
        key: `renders/${input.renderId}/chunks/${input.index}`,
        byteLength: input.frameEnd - input.frameStart,
      };
    },
    async mixAudio(input) {
      return { key: `renders/${input.renderId}/audio`, byteLength: 0 };
    },
    async assemble(input) {
      return {
        key: `renders/${input.renderId}/output.png`,
        contentType: "image/png",
        byteLength: input.chunkKeys.length,
      };
    },
  };
}

export function createMemoryMedia(): MediaFunctions {
  return {
    async ingest(input) {
      if (input.sequence) {
        return {
          kind: "sequence",
          durationFrames: 1,
          width: 1,
          height: 1,
          hasAudio: false,
          hasAlpha: false,
          fps: { numerator: input.sequence.fps, denominator: 1 },
          frameCount: 1,
          error: null,
        };
      }
      if (input.contentType.startsWith("image/")) {
        return {
          kind: "image",
          durationFrames: null,
          width: 1,
          height: 1,
          hasAudio: false,
          hasAlpha: input.contentType.includes("png"),
          fps: null,
          frameCount: null,
          error: null,
        };
      }
      if (input.contentType.startsWith("audio/")) {
        return {
          kind: "audio",
          durationFrames: 30,
          width: null,
          height: null,
          hasAudio: true,
          hasAlpha: false,
          fps: null,
          frameCount: null,
          error: null,
        };
      }
      return {
        kind: "video",
        durationFrames: 30,
        width: 2,
        height: 2,
        hasAudio: false,
        hasAlpha: false,
        fps: { numerator: 30, denominator: 1 },
        frameCount: null,
        error: null,
      };
    },
    async fetchUrl(input) {
      const url = new URL(input.url);
      if (url.protocol !== "https:") {
        throw new Error("Only public https URLs can be imported");
      }
      const bytes = new TextEncoder().encode("invook");
      return {
        bytes,
        contentType: "application/octet-stream",
        filename: url.pathname.split("/").pop() || "download",
      };
    },
  };
}

export function createMemoryRealtimeBus(): RealtimeBus {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  return {
    async publish(message) {
      for (const listener of listeners.get(message.topic) ?? []) {
        listener(message.payload);
      }
    },
    async subscribe(topic, listener) {
      const set = listeners.get(topic) ?? new Set();
      set.add(listener);
      listeners.set(topic, set);
      return async () => {
        set.delete(listener);
      };
    },
  };
}
