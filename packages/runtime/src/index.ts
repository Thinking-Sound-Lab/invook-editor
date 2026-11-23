// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/runtime`. Not a public API.
 * Stage, seek(frame), scene mounting and clock shims.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as timelinePackageId } from "@invook/timeline";
import { packageId as scene_kitPackageId } from "@invook/scene-kit";

export const packageId = "@invook/runtime" as const;
export const dependsOn = [timelinePackageId, scene_kitPackageId] as const;
