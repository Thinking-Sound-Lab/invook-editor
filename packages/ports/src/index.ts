// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/ports`. Not a public API.
 * Interfaces only. A port is added when a second implementation, or a test fake, exists.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/ports" as const;
export const dependsOn = [schemaPackageId] as const;
