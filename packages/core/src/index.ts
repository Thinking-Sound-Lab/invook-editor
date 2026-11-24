// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/core`. Not a public API.
 * Use cases and job steps. They receive ports as arguments and never choose an adapter.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";
import { packageId as opsPackageId } from "@invook/ops";
import { packageId as contractPackageId } from "@invook/contract";

export const packageId = "@invook/core" as const;
export const dependsOn = [
  portsPackageId,
  schemaPackageId,
  opsPackageId,
  contractPackageId,
] as const;
