// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/render-lambda`. Not a public API.
 * Invokes the render function.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/render-lambda" as const;
export const adapterId = "render-lambda" as const;
export const dependsOn = [portsPackageId] as const;
