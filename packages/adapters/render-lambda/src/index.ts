// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { InvokeCommand, LambdaClient, type LambdaClientConfig } from "@aws-sdk/client-lambda";
import type { RenderBackend } from "@invook/ports";
import { packageId as portsPackageId } from "@invook/ports";

export const packageId = "@invook/render-lambda" as const;
export const adapterId = "render-lambda" as const;
export const dependsOn = [portsPackageId] as const;

export interface LambdaInvoker {
  invoke(functionName: string, payload: unknown): Promise<unknown>;
}

export function createLambdaInvoker(config: LambdaClientConfig): LambdaInvoker {
  const client = new LambdaClient(config);
  return createLambdaInvokerFrom({
    async send(command) {
      const result = await client.send(command as InvokeCommand);
      const payload = result.Payload ? new TextDecoder().decode(result.Payload) : "";
      return result.FunctionError ? { payload, functionError: result.FunctionError } : { payload };
    },
  });
}

export function createLambdaInvokerFrom(client: {
  send(command: unknown): Promise<{ readonly payload: string; readonly functionError?: string }>;
}): LambdaInvoker {
  return {
    async invoke(functionName, payload) {
      const result = await client.send(
        new InvokeCommand({
          FunctionName: functionName,
          Payload: new TextEncoder().encode(JSON.stringify(payload)),
        }),
      );
      if (result.functionError) {
        throw new Error(result.payload || result.functionError);
      }
      return result.payload ? (JSON.parse(result.payload) as unknown) : null;
    },
  };
}

export function createLambdaRenderBackend(
  invoker: LambdaInvoker,
  functionName: string,
): RenderBackend {
  return {
    async renderStill(input) {
      const result = (await invoker.invoke(functionName, { method: "still", input })) as {
        base64: string;
      };
      return { contentType: "image/png", bytes: Buffer.from(result.base64, "base64") };
    },
    async renderChunk(input) {
      return (await invoker.invoke(functionName, { method: "chunk", input })) as {
        key: string;
        byteLength: number;
      };
    },
    async mixAudio(input) {
      return (await invoker.invoke(functionName, { method: "audio", input })) as {
        key: string;
        byteLength: number;
      };
    },
    async assemble(input) {
      return (await invoker.invoke(functionName, { method: "assemble", input })) as {
        key: string;
        contentType: string;
        byteLength: number;
      };
    },
  };
}
