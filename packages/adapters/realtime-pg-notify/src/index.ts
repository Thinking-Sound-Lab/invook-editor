// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/realtime-pg-notify`. Not a public API.
 * Postgres LISTEN/NOTIFY between API tasks.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/realtime-pg-notify" as const;
export const adapterId = "realtime-pg-notify" as const;
export const dependsOn = [portsPackageId] as const;
