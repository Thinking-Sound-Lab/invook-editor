// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type {
  FetchRequest,
  FetchResult,
  IngestRequest,
  IngestResult,
  MediaFunctions,
} from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/media-local" as const;
export const adapterId = "media-local" as const;
export const dependsOn = [portsPackageId] as const;

export interface SpawnedProcess {
  (
    command: string,
    args: readonly string[],
    stdin: Uint8Array,
  ): Promise<{ readonly code: number; readonly stdout: Uint8Array; readonly stderr: string }>;
}

/** In-process ingest and fetch. The app passes the function handlers. */
export function createLocalMedia(run: MediaFunctions): MediaFunctions {
  return {
    ingest: (input) => run.ingest(input),
    fetchUrl: (input) => run.fetchUrl(input),
  };
}

/** Process mode. stdin is the JSON request and stdout is the JSON result. */
export function createSpawnMedia(options: {
  readonly command: string;
  readonly spawn: SpawnedProcess;
}): MediaFunctions {
  const call = async <T>(method: string, body: unknown): Promise<T> => {
    const result = await options.spawn(
      options.command,
      [method],
      new TextEncoder().encode(JSON.stringify(body)),
    );
    if (result.code !== 0) {
      throw new Error(result.stderr || `Media process exited ${result.code}`);
    }
    return JSON.parse(new TextDecoder().decode(result.stdout)) as T;
  };
  return {
    ingest: (input: IngestRequest) =>
      call<IngestResult>("ingest", {
        ...input,
        bytes: Buffer.from(input.bytes).toString("base64"),
      }).then((result) => result),
    fetchUrl: async (input: FetchRequest) => {
      const result = await call<Omit<FetchResult, "bytes"> & { readonly bytes: string }>(
        "fetch",
        input,
      );
      return { ...result, bytes: Buffer.from(result.bytes, "base64") };
    },
  };
}
