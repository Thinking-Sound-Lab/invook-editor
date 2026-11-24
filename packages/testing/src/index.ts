// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/testing`. Not a public API.
 * Contract test suites for every port, and in-memory fakes.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";
import { packageId as schemaPackageId } from "@invook/schema";

export const packageId = "@invook/testing" as const;
export const dependsOn = [portsPackageId, schemaPackageId] as const;
