// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { operations } from "@invook/contract";
import { callOperation, InvookError, type Platform } from "@invook/core";
import { EDITING_GUIDE, editingTools, type ToolResult } from "@invook/editor";
import type { Principal } from "@invook/ports";
import { z } from "zod";
import { requireEditingPermission, type ProjectWorkspaces } from "./project-workspaces.js";

const HOSTED_NOTES = `

## On this server
Videos reach a project through an upload page: list_sources gives its link when the project has no video, and the user opens it in a browser. A client that can send files can instead call create_upload, PUT the file to uploadUrl, then call complete_upload. render returns a link that plays and downloads the mp4 for seven days; the user also finds every render in their Invook library.`;

export const projectIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .describe("The project to edit, from create_project or list_projects.");

export function createMcpServer(
  platform: Platform,
  principal: Principal,
  workspaces: ProjectWorkspaces,
): McpServer {
  const server = new McpServer(
    { name: "invook", version: "0.0.0" },
    { instructions: EDITING_GUIDE + HOSTED_NOTES },
  );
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
          return errorResult(error);
        }
      },
    );
  }
  for (const tool of editingTools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: z.object({ projectId: projectIdSchema }).extend(tool.input.shape),
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          const { projectId, ...input } = args as { projectId: string };
          requireEditingPermission(principal, tool);
          const workspace = await workspaces.open(platform, principal, projectId);
          return mcpContent(await tool.run(workspace, input));
        } catch (error) {
          return errorResult(error);
        }
      },
    );
  }
  server.registerResource(
    "editing-guide",
    "invook://guide/editing",
    { description: "How an agent edits a video with Invook", mimeType: "text/markdown" },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: EDITING_GUIDE + HOSTED_NOTES }],
    }),
  );
  server.registerPrompt(
    "rough-cut",
    {
      description:
        "Cut the pauses, filler and retakes out of a talking video, and put the takes in story order",
    },
    async () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: "Make a tight rough cut of my video with Invook: remove dead air, pauses, filler words and repeated takes, keep everything I meant to say in the order that makes the most sense, then render it and give me the link.",
          },
        },
      ],
    }),
  );
  return server;
}

/** A tool result as MCP content: the text, then each frame as an image. */
export function mcpContent(result: ToolResult) {
  return {
    content: [
      { type: "text" as const, text: result.text },
      ...(result.images ?? []).map((image) => ({
        type: "image" as const,
        data: Buffer.from(image.jpeg).toString("base64"),
        mimeType: "image/jpeg",
      })),
    ],
    ...(result.isError ? { isError: true } : {}),
  };
}

function errorResult(error: unknown) {
  const message =
    error instanceof InvookError ? `${error.code}: ${error.message}` : "The tool failed";
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

export async function handleMcp(
  platform: Platform,
  principal: Principal,
  workspaces: ProjectWorkspaces,
  request: Request,
): Promise<Response> {
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  const server = createMcpServer(platform, principal, workspaces);
  await server.connect(transport);
  return transport.handleRequest(request);
}
