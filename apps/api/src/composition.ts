// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * API composition root. This is the file that will construct adapters and pass
 * them into core. The markers below are not implementations.
 */
import { adapterId as authSupabase } from "@invook/auth-supabase";
import { packageId as contractPackageId } from "@invook/contract";
import { packageId as corePackageId } from "@invook/core";
import { adapterId as dbPostgres } from "@invook/db-postgres";
import { adapterId as realtimePgNotify } from "@invook/realtime-pg-notify";
import { adapterId as storageS3 } from "@invook/storage-s3";
import { adapterId as workflowTemporal } from "@invook/workflow-temporal";

export const composition = {
  core: corePackageId,
  contract: contractPackageId,
  adapters: [storageS3, dbPostgres, authSupabase, workflowTemporal, realtimePgNotify],
} as const;
