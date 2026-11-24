// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/transcribe-aws`. Not a public API.
 * Amazon Transcribe.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/transcribe-aws" as const;
export const adapterId = "transcribe-aws" as const;
export const dependsOn = [portsPackageId] as const;
