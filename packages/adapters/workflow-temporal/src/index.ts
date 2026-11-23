// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { JobKind, JobRef, JobStatus, WorkflowEngine } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/workflow-temporal" as const;
export const adapterId = "workflow-temporal" as const;
export const dependsOn = [portsPackageId] as const;

export interface WorkflowClient {
  start(input: {
    readonly workflowId: string;
    readonly kind: JobKind;
    readonly id: string;
  }): Promise<void>;
  cancel(workflowId: string): Promise<void>;
  describe(workflowId: string): Promise<JobStatus>;
}

export function workflowIdOf(job: JobRef): string {
  return `${job.kind}-${job.id}`;
}

/** Temporal client wrapper. The SDK connection lives in `./sdk` and is not loaded here. */
export function createTemporalEngine(client: WorkflowClient): WorkflowEngine {
  return {
    start: (job) => client.start({ workflowId: workflowIdOf(job), kind: job.kind, id: job.id }),
    cancel: (job) => client.cancel(workflowIdOf(job)),
    status: (job) => client.describe(workflowIdOf(job)),
  };
}

const workflowNames: Record<JobKind, string> = {
  ingest: "ingestAsset",
  "import-url": "importFromUrl",
  render: "renderProject",
  transcribe: "transcribeAsset",
};

export function workflowName(kind: JobKind): string {
  return workflowNames[kind];
}
