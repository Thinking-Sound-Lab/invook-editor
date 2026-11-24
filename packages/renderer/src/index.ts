// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/renderer`. Not a public API.
 * Render driver: Chromium, capture, the frame server, FfmpegRunner and the planner.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as runtimePackageId } from "@invook/runtime";
import { packageId as timelinePackageId } from "@invook/timeline";

export const packageId = "@invook/renderer" as const;
export const dependsOn = [runtimePackageId, timelinePackageId] as const;
