// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/storage-s3`. Not a public API.
 * Amazon S3 and MinIO blob storage.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/storage-s3" as const;
export const adapterId = "storage-s3" as const;
export const dependsOn = [portsPackageId] as const;
