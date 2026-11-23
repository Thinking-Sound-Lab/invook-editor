// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/function-render`. Not a public API.
 * Handlers for chunk, audio, assemble and still.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */
import { packageId as rendererPackageId } from "@invook/renderer";

export const packageId = "@invook/function-render" as const;
export const dependsOn = [rendererPackageId] as const;

export type FunctionHandler = (event: unknown, context: unknown) => Promise<unknown>;

export const handler: FunctionHandler = async () => {
  throw new Error("@invook/function-render is not implemented");
};
