// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scaffold marker for `@invook/function-ingest`. Not a public API.
 * ffprobe, proxies, thumbnails and waveforms.
 * Replace this module when the package is implemented. Keep the package name
 * and the dependency direction declared in package.json.
 */

export const packageId = "@invook/function-ingest" as const;

export type FunctionHandler = (event: unknown, context: unknown) => Promise<unknown>;

export const handler: FunctionHandler = async () => {
  throw new Error("@invook/function-ingest is not implemented");
};
