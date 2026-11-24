// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/audio-plan`. Not a public API.
 * Render graph to audio sources and gain envelopes.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as timelinePackageId } from "@invook/timeline";

export const packageId = "@invook/audio-plan" as const;
export const dependsOn = [timelinePackageId] as const;
