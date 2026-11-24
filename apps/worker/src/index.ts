// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Worker composition root. Workflow functions stay in `@invook/workflow-temporal`.
 * This module will construct adapters and start the worker. It does not connect
 * to Temporal in the scaffold.
 */
import { packageId as corePackageId } from "@invook/core";
import { adapterId as dbPostgres } from "@invook/db-postgres";
import { adapterId as mediaLambda } from "@invook/media-lambda";
import { adapterId as mediaLocal } from "@invook/media-local";
import { adapterId as renderLambda } from "@invook/render-lambda";
import { adapterId as renderLocal } from "@invook/render-local";
import { adapterId as storageS3 } from "@invook/storage-s3";
import { adapterId as transcribeAws } from "@invook/transcribe-aws";
import { adapterId as workflowTemporal } from "@invook/workflow-temporal";

export const packageId = "@invook/worker" as const;

export const composition = {
  core: corePackageId,
  adapters: [
    storageS3,
    dbPostgres,
    workflowTemporal,
    renderLambda,
    renderLocal,
    mediaLambda,
    mediaLocal,
    transcribeAws,
  ],
} as const;

export function main(): { readonly status: "not-configured" } {
  return { status: "not-configured" };
}
