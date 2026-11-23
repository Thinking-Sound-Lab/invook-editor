// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { JobStatus } from "@invook/ports";
import { workflowName, type WorkflowClient } from "./index.js";

/**
 * Connects to Temporal when TEMPORAL_ADDRESS is set. Unit tests inject a client
 * instead of calling this. A local server is `temporal server start-dev`.
 */
export async function connectTemporal(options: {
  readonly address: string;
  readonly namespace: string;
  readonly apiKey?: string;
}): Promise<WorkflowClient> {
  const { Client, Connection } = await import("@temporalio/client");
  const connection = await Connection.connect({
    address: options.address,
    ...(options.apiKey ? { apiKey: options.apiKey, tls: true } : {}),
  });
  const client = new Client({ connection, namespace: options.namespace });
  return {
    async start(input) {
      try {
        await client.workflow.start(workflowName(input.kind), {
          taskQueue: "invook",
          workflowId: input.workflowId,
          args: [input.id],
        });
      } catch (error) {
        if (!alreadyStarted(error)) {
          throw error;
        }
      }
    },
    async cancel(workflowId) {
      await client.workflow.getHandle(workflowId).cancel();
    },
    async describe(workflowId) {
      try {
        const description = await client.workflow.getHandle(workflowId).describe();
        return mapStatus(description.status.name);
      } catch {
        return "unknown";
      }
    },
  };
}

function alreadyStarted(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("name" in error)) {
    return false;
  }
  return String(error.name).includes("AlreadyStarted");
}

function mapStatus(name: string): JobStatus {
  if (name === "RUNNING") {
    return "running";
  }
  if (name === "COMPLETED") {
    return "completed";
  }
  if (name === "FAILED" || name === "TERMINATED" || name === "TIMED_OUT") {
    return "failed";
  }
  if (name === "CANCELLED") {
    return "cancelled";
  }
  return "unknown";
}
