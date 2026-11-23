// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/render-local`. Not a public API.
 * Runs the renderer image under Docker.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/render-local" as const;
export const adapterId = "render-local" as const;
export const dependsOn = [portsPackageId] as const;
