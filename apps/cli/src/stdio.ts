// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { operations } from "@invook/contract";
import { InvookClient } from "@invook/sdk";
import { z } from "zod";
import { uploadLocalFile } from "./upload.js";

export async function serveStdio(options: {
  baseUrl: string;
  apiKey?: string;
  fetch?: typeof fetch;
}): Promise<void> {
  const server = new McpServer({ name: "invook", version: "0.0.0" });
  const client = new InvookClient({
    baseUrl: options.baseUrl,
    ...(options.apiKey ? { apiKey: options.apiKey } : {}),
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });
  for (const operation of operations) {
    server.registerTool(
      operation.tool,
      {
        description: operation.description,
        inputSchema: operation.input,
      },
      async (args: unknown) => {
        try {
          const result = await client.call(operation.tool, (args ?? {}) as Record<string, unknown>);
          return { content: [{ type: "text" as const, text: JSON.stringify(result) }] };
        } catch (error) {
          const message = error instanceof Error ? error.message : "The tool failed";
          return { content: [{ type: "text" as const, text: message }], isError: true };
        }
      },
    );
  }
  server.registerTool(
    "upload_file",
    {
      description: "Read one video file from this machine and upload it.",
      inputSchema: z.object({
        path: z.string().min(1),
        projectId: z.string().min(1),
      }),
    },
    async (args) => {
      const argv = ["upload", args.path, "--project", args.projectId];
      const result = await uploadLocalFile(argv, client, {
        ...(options.fetch ? { fetch: options.fetch } : {}),
      });
      return {
        content: [{ type: "text" as const, text: result.stdout || "The upload failed.\n" }],
        ...(result.exitCode === 0 ? {} : { isError: true }),
      };
    },
  );
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
