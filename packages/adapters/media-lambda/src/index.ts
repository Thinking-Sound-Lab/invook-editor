// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/media-lambda`. Not a public API.
 * Invokes the ingest and fetch functions.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/media-lambda" as const;
export const adapterId = "media-lambda" as const;
export const dependsOn = [portsPackageId] as const;
