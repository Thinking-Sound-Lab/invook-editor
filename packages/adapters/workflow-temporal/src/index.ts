// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/workflow-temporal`. Not a public API.
 * Temporal client, workflow functions and activity registration.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/workflow-temporal" as const;
export const adapterId = "workflow-temporal" as const;
export const dependsOn = [portsPackageId] as const;
