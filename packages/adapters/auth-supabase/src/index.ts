// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/auth-supabase`. Not a public API.
 * Token verification and user lookup against Supabase Auth.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/auth-supabase" as const;
export const adapterId = "auth-supabase" as const;
export const dependsOn = [portsPackageId] as const;
