// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { permissionSchema, type Permission } from "@invook/schema";
import { z, type ZodType } from "zod";

const id = z.string().trim().min(1).max(128);
const seconds = z.number().finite();

const projectSummary = z.object({
  projectId: id,
  name: z.string(),
  revision: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  fps: z.number(),
  durationFrames: z.number().int(),
});

const assetView = z.object({
  assetId: id,
  status: z.enum(["uploading", "processing", "ready", "failed"]),
  kind: z.enum(["video", "audio", "image", "sequence", "font"]),
  filename: z.string(),
  durationFrames: z.number().int().nullable(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  hasAudio: z.boolean(),
  hasAlpha: z.boolean(),
  fps: z.number().nullable(),
  frameCount: z.number().int().nullable(),
  error: z.string().nullable(),
});

export interface OperationDefinition {
  readonly name: string;
  readonly tool: string;
  readonly description: string;
  readonly permission: Permission | null;
  readonly readOnly: boolean;
  readonly destructive: boolean;
  readonly input: ZodType;
  readonly output: ZodType;
  readonly rest: { readonly method: "GET" | "POST" | "PUT"; readonly path: string };
  readonly cli: readonly string[];
}

function operation(definition: OperationDefinition): OperationDefinition {
  return definition;
}

export const operations = [
  operation({
    name: "session.whoami",
    tool: "whoami",
    description: "Return the signed-in user, the client, and the upload limits.",
    permission: null,
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/whoami" },
    cli: ["whoami"],
    input: z.object({}),
    output: z.object({
      user: z.object({
        id: id,
        email: z.string().nullable(),
        displayName: z.string().nullable(),
      }),
      client: z.object({ id: z.string() }).nullable(),
      limits: z.object({
        maxUploadBytes: z.number(),
        maxMediaSeconds: z.number(),
        maxSequenceFrames: z.number(),
        maxSequenceBytes: z.number(),
      }),
    }),
  }),
  operation({
    name: "session.profile",
    tool: "update_profile",
    description: "Set the signed-in user's display name.",
    permission: null,
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/profile" },
    cli: ["profile", "name"],
    input: z.object({ displayName: z.string().trim().min(1).max(80) }),
    output: z.object({ userId: id, displayName: z.string() }),
  }),
  operation({
    name: "projects.list",
    tool: "list_projects",
    description: "List the caller's projects.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/projects" },
    cli: ["project", "list"],
    input: z.object({
      query: z.string().optional(),
      limit: z.number().int().positive().max(100).optional(),
      cursor: z.string().optional(),
    }),
    output: z.object({ projects: z.array(projectSummary), cursor: z.string().optional() }),
  }),
  operation({
    name: "projects.create",
    tool: "create_project",
    description: "Create a project. Defaults to 1920×1080 at 30 fps.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects" },
    cli: ["project", "create"],
    input: z.object({
      name: z.string().trim().min(1).max(200),
      width: z.number().int().positive().max(7680).optional(),
      height: z.number().int().positive().max(4320).optional(),
      fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
      background: z.string().min(1).max(80).optional(),
    }),
    output: z.object({ projectId: id, revision: z.number().int() }),
  }),
  operation({
    name: "projects.get",
    tool: "get_project",
    description: "Read a project.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/projects/:projectId" },
    cli: ["project", "get"],
    input: z.object({
      projectId: id,
      detail: z.enum(["summary", "timeline", "full"]).optional(),
    }),
    output: z.object({
      projectId: id,
      name: z.string(),
      revision: z.number().int(),
      detail: z.enum(["summary", "timeline", "full"]),
      document: z.unknown(),
    }),
  }),
  operation({
    name: "assets.createUpload",
    tool: "create_upload",
    description: "Reserve an asset and return a URL the client can PUT the file to.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/uploads" },
    cli: ["upload", "create"],
    input: z.object({
      projectId: id,
      filename: z.string().trim().min(1).max(240),
      sizeBytes: z.number().int().nonnegative(),
      contentType: z.string().trim().min(1).max(200),
    }),
    output: z.object({
      assetId: id,
      uploadUrl: z.string(),
      curl: z.string(),
      expiresAt: z.string(),
    }),
  }),
  operation({
    name: "assets.completeUpload",
    tool: "complete_upload",
    description: "Mark an upload finished so the file can be cut.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/assets/:assetId/complete" },
    cli: ["upload", "complete"],
    input: z.object({ assetId: id }),
    output: z.object({ assetId: id, status: z.string() }),
  }),
  operation({
    name: "assets.list",
    tool: "list_assets",
    description: "List assets in a project.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/projects/:projectId/assets" },
    cli: ["asset", "list"],
    input: z.object({
      projectId: id,
      kind: z.enum(["video", "audio", "image", "sequence", "font"]).optional(),
    }),
    output: z.object({ assets: z.array(assetView) }),
  }),
  operation({
    name: "assets.get",
    tool: "get_asset",
    description: "Read one asset.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/assets/:assetId" },
    cli: ["asset", "get"],
    input: z.object({ assetId: id }),
    output: assetView,
  }),
  operation({
    name: "cuts.trim",
    tool: "trim",
    description:
      "Keep the picture and sound from start to end of a video. Times are seconds. Returns a new video and leaves the source in place.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/assets/:assetId/trim" },
    cli: ["cut", "trim"],
    input: z.object({ assetId: id, start: seconds.nonnegative(), end: seconds.positive() }),
    output: z.object({
      assetId: id,
      durationSeconds: z.number().positive(),
      filename: z.string(),
    }),
  }),
  operation({
    name: "cuts.dropSpan",
    tool: "drop_span",
    description:
      "Remove the span from start to end and join the parts that remain. Times are seconds. Returns a new video.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/assets/:assetId/drop" },
    cli: ["cut", "drop"],
    input: z.object({ assetId: id, start: seconds.nonnegative(), end: seconds.positive() }),
    output: z.object({
      assetId: id,
      durationSeconds: z.number().positive(),
      filename: z.string(),
    }),
  }),
  operation({
    name: "cuts.export",
    tool: "export_cut",
    description:
      "Copy a cut into the library and return the path that plays and downloads the mp4.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/assets/:assetId/export" },
    cli: ["cut", "export"],
    input: z.object({ assetId: id }),
    output: z.object({
      assetId: id,
      durationSeconds: z.number().positive(),
      filename: z.string(),
      mediaPath: z.string(),
    }),
  }),
] as const satisfies readonly OperationDefinition[];

export type OperationName = (typeof operations)[number]["name"];

export function operationByName(name: string): OperationDefinition | undefined {
  return operations.find((item) => item.name === name);
}

export function operationByTool(tool: string): OperationDefinition | undefined {
  return operations.find((item) => item.tool === tool);
}

export function matchRest(
  method: string,
  path: string,
): { readonly operation: OperationDefinition; readonly params: Record<string, string> } | null {
  for (const operation of operations) {
    if (operation.rest.method !== method) {
      continue;
    }
    const params = matchPath(operation.rest.path, path);
    if (params) {
      return { operation, params };
    }
  }
  return null;
}

function matchPath(template: string, path: string): Record<string, string> | null {
  const expected = template.split("/");
  const actual = path.split("/");
  if (expected.length !== actual.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let index = 0; index < expected.length; index += 1) {
    const part = expected[index] ?? "";
    const value = actual[index] ?? "";
    if (part.startsWith(":")) {
      params[part.slice(1)] = decodeURIComponent(value);
    } else if (part !== value) {
      return null;
    }
  }
  return params;
}

export { permissionSchema };
