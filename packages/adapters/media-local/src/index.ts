// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/media-local`. Not a public API.
 * Runs ingest and fetch as local processes.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/media-local" as const;
export const adapterId = "media-local" as const;
export const dependsOn = [portsPackageId] as const;
