// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/contract`. Not a public API.
 * Operation registry that generates MCP, REST and CLI.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/contract" as const;
export const dependsOn = [schemaPackageId] as const;
