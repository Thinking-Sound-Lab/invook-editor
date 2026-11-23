// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { InvokeCommand, LambdaClient, type LambdaClientConfig } from "@aws-sdk/client-lambda";
import type { FetchResult, IngestResult, MediaFunctions } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/media-lambda" as const;
export const adapterId = "media-lambda" as const;
export const dependsOn = [portsPackageId] as const;

export interface LambdaInvoker {
  invoke(functionName: string, payload: unknown): Promise<unknown>;
}

export function createLambdaInvoker(config: LambdaClientConfig): LambdaInvoker {
  const client = new LambdaClient(config);
  return {
    async invoke(functionName, payload) {
      const result = await client.send(
        new InvokeCommand({
          FunctionName: functionName,
          Payload: new TextEncoder().encode(JSON.stringify(payload)),
        }),
      );
      if (result.FunctionError) {
        throw new Error(result.FunctionError);
      }
      const text = result.Payload ? new TextDecoder().decode(result.Payload) : "null";
      return JSON.parse(text) as unknown;
    },
  };
}

export function createLambdaMedia(
  invoker: LambdaInvoker,
  names: { readonly ingest: string; readonly fetch: string },
): MediaFunctions {
  return {
    async ingest(input) {
      return (await invoker.invoke(names.ingest, {
        filename: input.filename,
        contentType: input.contentType,
        bytes: Buffer.from(input.bytes).toString("base64"),
        sequence: input.sequence,
      })) as IngestResult;
    },
    async fetchUrl(input) {
      const result = (await invoker.invoke(names.fetch, input)) as Omit<FetchResult, "bytes"> & {
        bytes: string;
      };
      return {
        contentType: result.contentType,
        filename: result.filename,
        bytes: Buffer.from(result.bytes, "base64"),
      };
    },
  };
}
