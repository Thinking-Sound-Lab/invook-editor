// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { authoringGuide, makeVideoPrompt, operations } from "@invook/contract";
import { callOperation, InvookError, type Platform } from "@invook/core";
import type { Principal } from "@invook/ports";
import { projectDocumentSchema } from "@invook/schema";
import { z } from "zod";

export function createMcpServer(platform: Platform, principal: Principal): McpServer {
  const server = new McpServer({ name: "invook", version: "0.0.0" });
  for (const operation of operations) {
    server.registerTool(
      operation.tool,
      {
        description: operation.description,
        inputSchema: operation.input as z.ZodType,
        annotations: { readOnlyHint: operation.readOnly, destructiveHint: operation.destructive },
      },
      async (args: unknown) => {
        try {
          const result = await callOperation(platform, principal, operation.tool, args ?? {});
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result) }],
            structuredContent: result as Record<string, unknown>,
          };
        } catch (error) {
          const message =
            error instanceof InvookError ? `${error.code}: ${error.message}` : "The tool failed";
          return { content: [{ type: "text" as const, text: message }], isError: true };
        }
      },
    );
  }
  server.registerResource(
    "authoring-guide",
    "invook://guide/authoring",
    { description: "How an agent makes a video", mimeType: "text/markdown" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: authoringGuide }],
    }),
  );
  server.registerResource(
    "project-schema",
    "invook://schema/project",
    { description: "Project document schema", mimeType: "application/schema+json" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "application/schema+json",
          text: JSON.stringify(z.toJSONSchema(projectDocumentSchema)),
        },
      ],
    }),
  );
  server.registerPrompt(
    "cut-a-video",
    { description: "Trim or join one phone video" },
    async () => ({
      messages: [{ role: "user", content: { type: "text", text: makeVideoPrompt } }],
    }),
  );
  return server;
}

export async function handleMcp(
  platform: Platform,
  principal: Principal,
  request: Request,
): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  const server = createMcpServer(platform, principal);
  await server.connect(transport);
  return transport.handleRequest(request);
}
