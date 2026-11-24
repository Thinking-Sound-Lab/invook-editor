// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/player`. Not a public API.
 * Preview driver: playback, Web Audio and live patches.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as runtimePackageId } from "@invook/runtime";

export const packageId = "@invook/player" as const;
export const dependsOn = [runtimePackageId] as const;
