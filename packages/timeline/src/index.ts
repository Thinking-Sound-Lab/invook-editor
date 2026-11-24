// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/timeline`. Not a public API.
 * resolve(): a document to a render graph, with timing and transform maths.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/timeline" as const;
export const dependsOn = [schemaPackageId] as const;
