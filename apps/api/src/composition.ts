// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * API composition root. This file constructs adapters and passes them into core.
 */
import { adapterId as authSupabase } from "@invook/auth-supabase";
import { adapterId as billingDodo } from "@invook/billing-dodo";
import { packageId as contractPackageId } from "@invook/contract";
import { packageId as corePackageId } from "@invook/core";
import { adapterId as dbPostgres } from "@invook/db-postgres";
import { adapterId as storageS3 } from "@invook/storage-s3";

export const composition = {
  core: corePackageId,
  contract: contractPackageId,
  adapters: [storageS3, dbPostgres, authSupabase, billingDodo],
} as const;
