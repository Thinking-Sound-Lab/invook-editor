// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type JobKind = "render" | "ingest" | "import-url" | "transcribe";

export interface JobRef {
  readonly kind: JobKind;
  readonly id: string;
}

export type JobStatus = "running" | "completed" | "failed" | "cancelled" | "unknown";

/**
 * Start, cancel and read a job. The id is the row id in Postgres.
 * The same id never starts a second run.
 */
export interface WorkflowEngine {
  start(job: JobRef): Promise<void>;
  cancel(job: JobRef): Promise<void>;
  status(job: JobRef): Promise<JobStatus>;
}
