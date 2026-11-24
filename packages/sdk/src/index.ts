// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/sdk`. Not a public API.
 * Typed client for the REST API.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as contractPackageId } from "@invook/contract";

export const packageId = "@invook/sdk" as const;
export const dependsOn = [contractPackageId] as const;

export { packTar, padding, tarHeader } from "./archive.js";
export type { TarEntry } from "./archive.js";
export { InvookClient } from "./client.js";
export type { ClientOptions } from "./client.js";
