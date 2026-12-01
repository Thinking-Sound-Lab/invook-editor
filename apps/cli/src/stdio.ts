// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { operations } from "@invook/contract";
import { EDITING_GUIDE, editingTools } from "@invook/editor";
import { InvookClient } from "@invook/sdk";
import { z } from "zod";
import type { LocalProjects } from "./local-projects.js";
import { uploadLocalFile } from "./upload.js";

const projectId = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .describe("The project to edit, from create_project or list_projects.");

/** An editing tool's result as the REST route sends it: frames are base64 JPEG. */
export type EditResponse = {
  readonly text: string;
  readonly images?: readonly { readonly label: string; readonly jpeg: string }[];
  readonly isError?: boolean;
};

function mcpContent(result: EditResponse) {
  return {
    content: [
      { type: "text" as const, text: result.text },
      ...(result.images ?? []).map((image) => ({
        type: "image" as const,
        data: image.jpeg,
        mimeType: "image/jpeg",
      })),
    ],
    ...(result.isError ? { isError: true } : {}),
  };
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "The tool failed";
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

const HOSTED_NOTES = `

## On this server
This server edits projects stored in your Invook account. upload_file sends a video file from this computer into a project. render returns a link that plays and downloads the mp4.`;

/** `invook mcp`: Invook's hosted tools over stdio, with uploads read from this machine. */
export async function serveStdio(options: {
  baseUrl: string;
  apiKey?: string;
  fetch?: typeof fetch;
}): Promise<void> {
  const server = new McpServer(
    { name: "invook", version: "0.0.0" },
    { instructions: EDITING_GUIDE + HOSTED_NOTES },
  );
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
          return failure(error);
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
        inputSchema: z.object({ projectId }).extend(tool.input.shape),
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          const { projectId: id, ...input } = args as { projectId: string };
          const result = (await client.request(
            "POST",
            `/v1/projects/${encodeURIComponent(id)}/edit/${tool.name}`,
            input,
          )) as EditResponse;
          return mcpContent(result);
        } catch (error) {
          return failure(error);
        }
      },
    );
  }
  server.registerTool(
    "upload_file",
    {
      description:
        "Upload one video file from this computer into a project. It becomes the project's next source.",
      inputSchema: z.object({
        path: z.string().min(1).describe("Path of the video file on this computer."),
        projectId,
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
  await server.connect(new StdioServerTransport());
}

const LOCAL_NOTES = `

## On this server
Everything runs on this computer: videos are read where they are and never uploaded, and ffmpeg does the work here. add_video takes the path of a video file. render writes an mp4 into the project's folder and returns its path; give the user that path.`;

/** Build the local MCP server. `invook mcp --local` connects it to stdio. */
export function createLocalServer(projects: LocalProjects): McpServer {
  const server = new McpServer(
    { name: "invook-local", version: "0.0.0" },
    { instructions: EDITING_GUIDE + LOCAL_NOTES },
  );
  server.registerTool(
    "create_project",
    {
      title: "Create a project",
      description: "Make a new local project to hold videos and their cut. Returns its projectId.",
      inputSchema: z.object({ name: z.string().trim().min(1).max(120) }),
    },
    async (args) => {
      try {
        const created = await projects.create(args.name);
        return {
          content: [
            {
              type: "text" as const,
              text: `Created ${created.name} as projectId ${created.projectId} in ${created.folder}.`,
            },
          ],
        };
      } catch (error) {
        return failure(error);
      }
    },
  );
  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description: "List the local projects with their ids and how many videos each holds.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        const listed = await projects.list();
        const text =
          listed.length === 0
            ? "There are no local projects yet. Make one with create_project."
            : listed
                .map(
                  (item) =>
                    `${item.projectId}: ${item.name}, ${item.sources} video${item.sources === 1 ? "" : "s"}`,
                )
                .join("\n");
        return { content: [{ type: "text" as const, text }] };
      } catch (error) {
        return failure(error);
      }
    },
  );
  server.registerTool(
    "add_video",
    {
      title: "Add a video",
      description:
        "Add a video file from this computer to a project as its next source. The file is read in place, not copied.",
      inputSchema: z.object({
        projectId,
        path: z.string().min(1).describe("Absolute path of the video file."),
      }),
    },
    async (args) => {
      try {
        const text = await projects.addVideo(args.projectId, args.path);
        return { content: [{ type: "text" as const, text }] };
      } catch (error) {
        return failure(error);
      }
    },
  );
  for (const tool of editingTools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: z.object({ projectId }).extend(tool.input.shape),
        annotations: { readOnlyHint: tool.readOnly, destructiveHint: false },
      },
      async (args: Record<string, unknown>) => {
        try {
          const { projectId: id, ...input } = args as { projectId: string };
          const result = await tool.run(await projects.open(id), input);
          return mcpContent({
            text: result.text,
            images: (result.images ?? []).map((image) => ({
              label: image.label,
              jpeg: Buffer.from(image.jpeg).toString("base64"),
            })),
            ...(result.isError ? { isError: true } : {}),
          });
        } catch (error) {
          return failure(error);
        }
      },
    );
  }
  return server;
}

export async function serveLocalStdio(projects: LocalProjects): Promise<void> {
  await createLocalServer(projects).connect(new StdioServerTransport());
}
