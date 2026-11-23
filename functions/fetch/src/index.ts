// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/function-fetch`. Not a public API.
 * URL import with protection against server-side request forgery.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */

export const packageId = "@invook/function-fetch" as const;

export type FunctionHandler = (event: unknown, context: unknown) => Promise<unknown>;

export const handler: FunctionHandler = async () => {
  throw new Error("@invook/function-fetch is not implemented");
};
