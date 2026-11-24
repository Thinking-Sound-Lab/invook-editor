// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface WorkerActivities {
  ingestAsset(id: string): Promise<void>;
  fetchAsset(id: string): Promise<void>;
  renderProject(id: string): Promise<void>;
  cancelRender(id: string): Promise<void>;
}

/**
 * Starts a Temporal worker. Imported only by the worker process, and only when
 * TEMPORAL_ADDRESS is set. Native bundling needs the approved package builds.
 */
export interface TemporalWorkerHandle {
  run(): Promise<void>;
  shutdown(): void;
}

export async function createTemporalWorker(options: {
  readonly address: string;
  readonly namespace: string;
  readonly apiKey?: string;
  readonly activities: WorkerActivities;
  readonly workflowsPath?: string;
}): Promise<TemporalWorkerHandle> {
  const [{ NativeConnection, Worker }, { Context }] = await Promise.all([
    import("@temporalio/worker"),
    import("@temporalio/activity"),
  ]);
  const connection = await NativeConnection.connect({
    address: options.address,
    ...(options.apiKey ? { apiKey: options.apiKey, tls: true } : {}),
  });
  const withHeartbeat = async <T>(run: () => Promise<T>): Promise<T> => {
    // About once a minute, as section 9.3 describes. The server still accepts
    // a heartbeat only every ~96 seconds (80% of the 2-minute timeout).
    const timer = setInterval(() => {
      try {
        Context.current().heartbeat();
      } catch {
        // The activity context is absent in a direct call.
      }
    }, 60_000);
    try {
      return await run();
    } finally {
      clearInterval(timer);
    }
  };
  const worker = await Worker.create({
    connection,
    namespace: options.namespace,
    taskQueue: "invook",
    workflowsPath: options.workflowsPath ?? defaultWorkflowsPath(),
    activities: {
      ingestAsset: (id: string) => withHeartbeat(() => options.activities.ingestAsset(id)),
      fetchAsset: (id: string) => withHeartbeat(() => options.activities.fetchAsset(id)),
      renderProject: (id: string) => withHeartbeat(() => options.activities.renderProject(id)),
      cancelRender: (id: string) => options.activities.cancelRender(id),
    },
  });
  return {
    run: () => worker.run(),
    shutdown: () => worker.shutdown(),
  };
}

export async function startTemporalWorker(options: {
  readonly address: string;
  readonly namespace: string;
  readonly apiKey?: string;
  readonly activities: WorkerActivities;
}): Promise<void> {
  const worker = await createTemporalWorker(options);
  await worker.run();
}

function defaultWorkflowsPath(): string {
  const compiled = fileURLToPath(new URL("./workflows.js", import.meta.url));
  if (existsSync(compiled)) {
    return compiled;
  }
  return fileURLToPath(new URL("./workflows.ts", import.meta.url));
}
