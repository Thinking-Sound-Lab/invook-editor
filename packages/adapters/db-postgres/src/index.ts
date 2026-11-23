// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/db-postgres`. Not a public API.
 * Drizzle repositories and row-level security policies on PostgreSQL.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/db-postgres" as const;
export const adapterId = "db-postgres" as const;
export const dependsOn = [portsPackageId] as const;
