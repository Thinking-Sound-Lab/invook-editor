// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { jsonValueSchema, permissionSchema, type Permission } from "@invook/schema";
import { z, type ZodType } from "zod";

const id = z.string().trim().min(1).max(128);
const seconds = z.number().finite();

const transformInput = z.object({
  x: z.number().finite().optional(),
  y: z.number().finite().optional(),
  scale: z.number().finite().positive().optional(),
  rotation: z.number().finite().optional(),
});

const transitionInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("none") }),
  z.object({ kind: z.literal("fade"), duration: seconds.nonnegative() }),
]);

const clipCommon = {
  id: id.optional(),
  name: z.string().trim().min(1).max(200).optional(),
  start: seconds.nonnegative(),
  duration: seconds.positive(),
  transform: transformInput.optional(),
  opacity: z.number().min(0).max(1).optional(),
  enter: transitionInput.optional(),
  exit: transitionInput.optional(),
};

const mediaInput = {
  assetId: id,
  sourceIn: seconds.nonnegative().optional(),
  speed: z.number().finite().positive().optional(),
  volume: z.number().min(0).max(1).optional(),
  fadeIn: seconds.nonnegative().optional(),
  fadeOut: seconds.nonnegative().optional(),
};

export const publicClipSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("video"), ...clipCommon, ...mediaInput }),
  z.object({ type: z.literal("audio"), ...clipCommon, ...mediaInput }),
  z.object({ type: z.literal("image"), ...clipCommon, ...mediaInput }),
  z.object({
    type: z.literal("sequence"),
    ...clipCommon,
    assetId: id,
    sourceIn: z.number().int().nonnegative().optional(),
    speed: z.number().finite().positive().optional(),
    atEnd: z.enum(["hold", "loop", "none"]).optional(),
  }),
  z.object({
    type: z.literal("text"),
    ...clipCommon,
    text: z.string().max(4000),
    fontFamily: z.string().min(1).max(200).optional(),
    fontSize: z.number().finite().positive().optional(),
    fill: z.string().min(1).max(80).optional(),
    align: z.enum(["left", "center", "right"]).optional(),
  }),
  z.object({
    type: z.literal("shape"),
    ...clipCommon,
    shape: z.enum(["rect", "ellipse"]),
    fill: z.string().min(1).max(80).optional(),
    width: z.number().finite().positive().optional(),
    height: z.number().finite().positive().optional(),
  }),
  z.object({
    type: z.literal("scene"),
    ...clipCommon,
    sceneId: id,
    params: z.record(z.string(), jsonValueSchema).optional(),
  }),
]);

export const publicOperationSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("addTrack"),
    id: id.optional(),
    kind: z.enum(["video", "audio", "overlay"]),
    name: z.string().trim().min(1).max(200).optional(),
  }),
  z.object({ op: z.literal("addClip"), trackId: id, clip: publicClipSchema }),
  z.object({
    op: z.literal("updateClip"),
    clipId: id,
    patch: z.object({
      start: seconds.nonnegative().optional(),
      duration: seconds.positive().optional(),
      opacity: z.number().min(0).max(1).optional(),
      text: z.string().max(4000).optional(),
      params: z.record(z.string(), jsonValueSchema).optional(),
    }),
  }),
  z.object({
    op: z.literal("moveClip"),
    clipId: id,
    toTrackId: id.optional(),
    start: seconds.nonnegative().optional(),
  }),
  z.object({ op: z.literal("splitClip"), clipId: id, at: seconds.nonnegative() }),
  z.object({
    op: z.literal("trimClip"),
    clipId: id,
    start: seconds.nonnegative().optional(),
    duration: seconds.positive().optional(),
    sourceIn: seconds.nonnegative().optional(),
  }),
  z.object({ op: z.literal("removeClip"), clipId: id }),
  z.object({ op: z.literal("rippleDelete"), clipId: id }),
  z.object({
    op: z.literal("setSettings"),
    width: z.number().int().positive().max(7680).optional(),
    height: z.number().int().positive().max(4320).optional(),
    fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]).optional(),
    background: z.string().min(1).max(80).optional(),
  }),
]);

export type PublicOperation = z.infer<typeof publicOperationSchema>;
export type PublicClip = z.infer<typeof publicClipSchema>;

const projectSummary = z.object({
  projectId: id,
  name: z.string(),
  revision: z.number().int(),
  width: z.number().int(),
  height: z.number().int(),
  fps: z.number(),
  durationFrames: z.number().int(),
  previewUrl: z.string(),
});

const finding = z.object({
  severity: z.enum(["error", "warning"]),
  path: z.string(),
  message: z.string(),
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
    output: z.object({ projectId: id, revision: z.number().int(), previewUrl: z.string() }),
  }),
  operation({
    name: "projects.get",
    tool: "get_project",
    description:
      "Read a project. summary is compact, timeline includes clips, full adds scenes and subtitles.",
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
      previewUrl: z.string(),
      document: z.unknown(),
    }),
  }),
  operation({
    name: "projects.previewLink",
    tool: "get_preview_link",
    description: "Return the live preview URL. link access adds a revocable read token.",
    permission: "projects:read",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/preview-link" },
    cli: ["preview"],
    input: z.object({ projectId: id, access: z.enum(["private", "link"]).optional() }),
    output: z.object({ url: z.string(), token: z.string().optional() }),
  }),
  operation({
    name: "projects.revokePreviewLink",
    tool: "revoke_preview_link",
    description: "Revoke a read-only preview link. The token stops working immediately.",
    permission: "projects:write",
    readOnly: false,
    destructive: true,
    rest: { method: "POST", path: "/v1/projects/:projectId/preview-link/revoke" },
    cli: ["share", "revoke"],
    input: z.object({ projectId: id, token: z.string().min(1) }),
    output: z.object({ revoked: z.literal(true) }),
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
      sequence: z
        .object({
          fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]),
          startNumber: z.number().int().optional(),
        })
        .optional(),
    }),
    output: z.object({
      assetId: id,
      uploadUrl: z.string(),
      curl: z.string(),
      uploadPageUrl: z.string(),
      expiresAt: z.string(),
    }),
  }),
  operation({
    name: "assets.completeUpload",
    tool: "complete_upload",
    description: "Mark an upload finished and start ingest.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/assets/:assetId/complete" },
    cli: ["upload", "complete"],
    input: z.object({ assetId: id }),
    output: z.object({ assetId: id, status: z.string() }),
  }),
  operation({
    name: "assets.importUrl",
    tool: "import_asset_from_url",
    description: "Download a public https URL into the project and ingest it.",
    permission: "assets:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/imports" },
    cli: ["asset", "import"],
    input: z.object({
      projectId: id,
      url: z.string().url(),
      name: z.string().trim().min(1).max(240).optional(),
      attribution: z.string().max(500).optional(),
      sequence: z
        .object({
          fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(60)]),
          startNumber: z.number().int().optional(),
        })
        .optional(),
    }),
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
    description: "Read one asset, including ingest status.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/assets/:assetId" },
    cli: ["asset", "get"],
    input: z.object({ assetId: id }),
    output: assetView,
  }),
  operation({
    name: "timeline.edit",
    tool: "edit_timeline",
    description: "Apply a batch of track, clip and settings operations. Times are seconds.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/ops" },
    cli: ["timeline", "edit"],
    input: z.object({
      projectId: id,
      ops: z.array(publicOperationSchema).min(1).max(200),
      baseRevision: z.number().int().nonnegative().optional(),
      dryRun: z.boolean().optional(),
    }),
    output: z.object({
      revision: z.number().int(),
      previewUrl: z.string(),
      results: z.array(z.object({ index: z.number(), type: z.string() })),
      warnings: z.array(z.string()),
    }),
  }),
  operation({
    name: "scenes.write",
    tool: "write_scene",
    description: "Create or replace scene files and return lint findings.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "PUT", path: "/v1/projects/:projectId/scenes" },
    cli: ["scene", "push"],
    input: z.object({
      projectId: id,
      sceneId: id.optional(),
      name: z.string().trim().min(1).max(200),
      files: z
        .array(z.object({ path: z.string().min(1), content: z.string() }))
        .min(1)
        .max(32),
      paramsSchema: z.record(z.string(), jsonValueSchema).optional(),
      duration: seconds.positive().optional(),
    }),
    output: z.object({
      sceneId: id,
      revision: z.number().int(),
      previewUrl: z.string(),
      lint: z.array(finding),
    }),
  }),
  operation({
    name: "scenes.patch",
    tool: "patch_scene",
    description: "Replace exact text in one scene file.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/scenes/:sceneId/patch" },
    cli: ["scene", "patch"],
    input: z.object({
      sceneId: id,
      path: z.string().min(1),
      edits: z.array(z.object({ oldText: z.string().min(1), newText: z.string() })).min(1),
    }),
    output: z.object({
      sceneId: id,
      revision: z.number().int(),
      previewUrl: z.string(),
      lint: z.array(finding),
    }),
  }),
  operation({
    name: "scenes.read",
    tool: "read_scene",
    description: "Read scene file contents.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/scenes/:sceneId" },
    cli: ["scene", "read"],
    input: z.object({ sceneId: id, path: z.string().optional() }),
    output: z.object({
      sceneId: id,
      files: z.array(z.object({ path: z.string(), content: z.string(), hash: z.string() })),
    }),
  }),
  operation({
    name: "scenes.libraries",
    tool: "list_scene_libraries",
    description: "List scene libraries an agent may import.",
    permission: null,
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/scene-libraries" },
    cli: ["scene", "libraries"],
    input: z.object({}),
    output: z.object({
      libraries: z.array(
        z.object({
          name: z.string(),
          version: z.string(),
          licence: z.string(),
          importPath: z.string(),
        }),
      ),
    }),
  }),
  operation({
    name: "frames.render",
    tool: "render_frames",
    description: "Render still frames so the agent can see the composition.",
    permission: "renders:write",
    readOnly: true,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/frames" },
    cli: ["frames"],
    input: z.object({
      projectId: id,
      times: z.array(seconds.nonnegative()).min(1).max(8),
      width: z.number().int().positive().max(1920).optional(),
      saveAsAsset: z.boolean().optional(),
    }),
    output: z.object({
      revision: z.number().int(),
      frames: z.array(
        z.object({ time: z.number(), contentType: z.literal("image/png"), base64: z.string() }),
      ),
    }),
  }),
  operation({
    name: "projects.validate",
    tool: "validate_project",
    description:
      "Check assets, gaps, scene lint (including scenes too heavy for CPU), sample-frame timing, text outside the frame, and seek order.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/validate" },
    cli: ["project", "validate"],
    input: z.object({ projectId: id }),
    output: z.object({ errors: z.array(finding), warnings: z.array(finding) }),
  }),
  operation({
    name: "subtitles.set",
    tool: "set_subtitles",
    description: "Set agent-supplied subtitle cues. Times are seconds.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/subtitles" },
    cli: ["subtitles", "set"],
    input: z.object({
      projectId: id,
      trackId: id.optional(),
      cues: z
        .array(
          z.object({
            id: id.optional(),
            start: seconds.nonnegative(),
            end: seconds.positive(),
            text: z.string().max(4000),
          }),
        )
        .optional(),
      style: z
        .object({
          fontFamily: z.string().optional(),
          fontSize: z.number().positive().optional(),
          color: z.string().optional(),
          background: z.string().optional(),
          position: z.enum(["bottom", "middle", "top"]).optional(),
        })
        .optional(),
      burnIn: z.boolean().optional(),
    }),
    output: z.object({ trackId: id, revision: z.number().int(), previewUrl: z.string() }),
  }),
  operation({
    name: "renders.start",
    tool: "start_render",
    description: "Pin the current revision and start a render job.",
    permission: "renders:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/renders" },
    cli: ["render", "start"],
    input: z.object({
      projectId: id,
      preset: z.enum(["draft", "720p", "1080p"]).optional(),
    }),
    output: z.object({ renderId: id, status: z.string() }),
  }),
  operation({
    name: "renders.get",
    tool: "get_render",
    description:
      "Read render status. waitSeconds long-polls until the job leaves pending or running.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/renders/:renderId" },
    cli: ["render", "get"],
    input: z.object({
      renderId: id,
      waitSeconds: z.number().int().nonnegative().max(50).optional(),
    }),
    output: z.object({
      renderId: id,
      status: z.string(),
      progress: z.object({ completed: z.number(), total: z.number() }),
      outputUrl: z.string().nullable(),
      engine: z.string(),
      error: z.string().nullable(),
    }),
  }),
  operation({
    name: "renders.cancel",
    tool: "cancel_render",
    description: "Cancel a render job.",
    permission: "renders:write",
    readOnly: false,
    destructive: true,
    rest: { method: "POST", path: "/v1/renders/:renderId/cancel" },
    cli: ["render", "cancel"],
    input: z.object({ renderId: id }),
    output: z.object({ renderId: id, status: z.string() }),
  }),
  operation({
    name: "projects.revisions",
    tool: "list_revisions",
    description: "List recent revisions.",
    permission: "projects:read",
    readOnly: true,
    destructive: false,
    rest: { method: "GET", path: "/v1/projects/:projectId/revisions" },
    cli: ["revision", "list"],
    input: z.object({ projectId: id, limit: z.number().int().positive().max(100).optional() }),
    output: z.object({
      revisions: z.array(
        z.object({
          revision: z.number().int(),
          createdAt: z.string(),
          operations: z.array(z.string()),
        }),
      ),
    }),
  }),
  operation({
    name: "projects.undo",
    tool: "undo",
    description: "Append the inverse of one revision, or of every revision after toRevision.",
    permission: "projects:write",
    readOnly: false,
    destructive: false,
    rest: { method: "POST", path: "/v1/projects/:projectId/undo" },
    cli: ["project", "undo"],
    input: z.object({ projectId: id, toRevision: z.number().int().nonnegative().optional() }),
    output: z.object({ revision: z.number().int(), previewUrl: z.string() }),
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
