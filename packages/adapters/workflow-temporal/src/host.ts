// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { fileURLToPath } from "node:url";

export interface WorkerActivities {
  ingestAsset(id: string): Promise<void>;
  fetchAsset(id: string): Promise<void>;
  renderProject(id: string): Promise<void>;
}

/**
 * Starts a Temporal worker. Imported only by the worker process, and only when
 * TEMPORAL_ADDRESS is set. Native bundling needs the approved package builds.
 */
export async function startTemporalWorker(options: {
  readonly address: string;
  readonly namespace: string;
  readonly apiKey?: string;
  readonly activities: WorkerActivities;
}): Promise<void> {
  const [{ NativeConnection, Worker }, { Context }] = await Promise.all([
    import("@temporalio/worker"),
    import("@temporalio/activity"),
  ]);
  const connection = await NativeConnection.connect({
    address: options.address,
    ...(options.apiKey ? { apiKey: options.apiKey, tls: true } : {}),
  });
  const withHeartbeat = async <T>(run: () => Promise<T>): Promise<T> => {
    const timer = setInterval(() => {
      try {
        Context.current().heartbeat();
      } catch {
        // The activity context is absent in a direct call.
      }
    }, 10_000);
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
    workflowsPath: fileURLToPath(new URL("./workflows.js", import.meta.url)),
    activities: {
      ingestAsset: (id: string) => withHeartbeat(() => options.activities.ingestAsset(id)),
      fetchAsset: (id: string) => withHeartbeat(() => options.activities.fetchAsset(id)),
      renderProject: (id: string) => withHeartbeat(() => options.activities.renderProject(id)),
    },
  });
  await worker.run();
}
