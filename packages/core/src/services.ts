// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, randomBytes } from "node:crypto";
import { applyOperations, type DocumentOperation } from "@invook/ops";
import type { Principal, ProjectRecord } from "@invook/ports";
import {
  MAX_MEDIA_BYTES,
  MAX_MEDIA_SECONDS,
  MAX_SEQUENCE_BYTES,
  MAX_SEQUENCE_FRAMES,
  createProjectDocument,
  defaultSubtitleStyle,
  frameRate,
  framesPerSecond,
  permissions,
  projectDurationFrames,
  secondsToFrames,
  toJson,
  type AssetRecord,
  type JsonValue,
  type Permission,
  type ProjectDocument,
} from "@invook/schema";
import { compileOperations } from "./compile.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";
import { lintSceneFile } from "./scene-check.js";

const ALL_PERMISSIONS: readonly Permission[] = permissions;

export function hashApiKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function mintApiKey(): {
  readonly token: string;
  readonly hash: string;
  readonly prefix: string;
} {
  const token = `inv_${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashApiKey(token), prefix: token.slice(0, 12) };
}

export function sha256Text(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function principalFromApiKey(
  platform: Platform,
  token: string,
): Promise<Principal | null> {
  if (!token.startsWith("inv_")) {
    return null;
  }
  const record = await platform.apiKeys.getByHash(hashApiKey(token));
  if (!record) {
    return null;
  }
  if (record.expiresAt && record.expiresAt < platform.now()) {
    return null;
  }
  const user = await platform.users.get(record.userId);
  return {
    userId: record.userId,
    email: user?.email ?? null,
    clientId: null,
    permissions: record.permissions,
    tokenKind: "api-key",
  };
}

export async function whoami(platform: Platform, principal: Principal) {
  if (principal.clientId) {
    await platform.grants.touch(principal.userId, principal.clientId, platform.now());
  }
  const user = await platform.users.get(principal.userId);
  return {
    user: {
      id: principal.userId,
      email: principal.email,
      displayName: user?.displayName ?? null,
    },
    client: principal.clientId ? { id: principal.clientId } : null,
    limits: {
      maxUploadBytes: MAX_MEDIA_BYTES,
      maxMediaSeconds: MAX_MEDIA_SECONDS,
      maxSequenceFrames: MAX_SEQUENCE_FRAMES,
      maxSequenceBytes: MAX_SEQUENCE_BYTES,
    },
  };
}

export async function updateProfile(
  platform: Platform,
  principal: Principal,
  input: { readonly displayName: string },
) {
  const existing = await platform.users.get(principal.userId);
  const now = platform.now();
  await platform.users.upsert({
    id: principal.userId,
    email: principal.email ?? existing?.email ?? null,
    displayName: input.displayName,
    createdAt: existing?.createdAt ?? now,
  });
  return { userId: principal.userId, displayName: input.displayName };
}

export async function issueDevKey(
  platform: Platform,
  input: { readonly email?: string; readonly displayName?: string },
) {
  const userId = platform.newId("user");
  const now = platform.now();
  await platform.users.upsert({
    id: userId,
    email: input.email ?? "local@invook.dev",
    displayName: input.displayName ?? "Local",
    createdAt: now,
  });
  const minted = mintApiKey();
  await platform.apiKeys.insert({
    id: platform.newId("key"),
    userId,
    hash: minted.hash,
    prefix: minted.prefix,
    permissions: ALL_PERMISSIONS,
    createdAt: now,
    expiresAt: null,
    revokedAt: null,
  });
  return { token: minted.token, userId };
}

export async function startPairing(platform: Platform, permissionsAsked?: readonly Permission[]) {
  const code = randomBytes(4).toString("hex");
  const now = platform.now();
  const expiresAt = new Date(Date.parse(now) + 10 * 60 * 1000).toISOString();
  await platform.pairing.insert({
    code,
    permissions: permissionsAsked ?? ALL_PERMISSIONS,
    createdAt: now,
    expiresAt,
    userId: null,
    token: null,
  });
  const url = new URL("/pair", platform.appOrigin);
  url.searchParams.set("code", code);
  return { code, url: url.toString(), expiresAt };
}

export async function confirmPairing(platform: Platform, principal: Principal, code: string) {
  const pairing = await platform.pairing.get(code);
  if (!pairing || pairing.expiresAt < platform.now()) {
    throw new InvookError("E_NOT_FOUND", "That pairing code is unknown or expired");
  }
  const minted = mintApiKey();
  await platform.apiKeys.insert({
    id: platform.newId("key"),
    userId: principal.userId,
    hash: minted.hash,
    prefix: minted.prefix,
    permissions: pairing.permissions,
    createdAt: platform.now(),
    expiresAt: null,
    revokedAt: null,
  });
  const confirmed = await platform.pairing.confirm(code, principal.userId, minted.token);
  if (!confirmed) {
    throw new InvookError("E_CONFLICT", "That pairing code was already confirmed");
  }
  return { status: "confirmed" as const };
}

export async function pollPairing(platform: Platform, code: string) {
  const taken = await platform.pairing.takeToken(code);
  if (taken?.token) {
    return { status: "ready" as const, token: taken.token };
  }
  const pairing = await platform.pairing.get(code);
  if (!pairing || pairing.userId || pairing.expiresAt < platform.now()) {
    throw new InvookError("E_NOT_FOUND", "That pairing code is unknown or expired");
  }
  return { status: "pending" as const };
}

export async function createProject(
  platform: Platform,
  principal: Principal,
  input: {
    readonly name: string;
    readonly width?: number;
    readonly height?: number;
    readonly fps?: 24 | 25 | 30 | 60;
    readonly background?: string;
  },
) {
  const id = platform.newId("prj");
  const now = platform.now();
  const document = createProjectDocument({
    id,
    ...(input.width !== undefined ? { width: input.width } : {}),
    ...(input.height !== undefined ? { height: input.height } : {}),
    ...(input.fps !== undefined ? { fps: frameRate(input.fps) } : {}),
    ...(input.background !== undefined ? { background: input.background } : {}),
  });
  await platform.projects.insert({
    id,
    ownerId: principal.userId,
    name: input.name,
    document,
    createdAt: now,
    updatedAt: now,
  });
  return { projectId: id, revision: 0, previewUrl: previewUrl(platform, id) };
}

export async function listProjects(
  platform: Platform,
  principal: Principal,
  input: { readonly query?: string; readonly limit?: number; readonly cursor?: string },
) {
  const page = await platform.projects.list({
    ownerId: principal.userId,
    ...(input.query ? { text: input.query } : {}),
    limit: input.limit ?? 20,
    ...(input.cursor ? { cursor: input.cursor } : {}),
  });
  return {
    projects: page.projects.map((project) => summarize(platform, project)),
    ...(page.cursor ? { cursor: page.cursor } : {}),
  };
}

export async function getProject(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly detail?: "summary" | "timeline" | "full" },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const detail = input.detail ?? "timeline";
  return {
    projectId: project.id,
    name: project.name,
    revision: project.document.revision,
    detail,
    previewUrl: previewUrl(platform, project.id),
    document: projectView(platform, project, detail),
  };
}

export async function previewLink(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly access?: "private" | "link" },
) {
  await ownedProject(platform, principal, input.projectId);
  if (input.access === "link") {
    const token = randomBytes(24).toString("base64url");
    await platform.shares.insert({
      token,
      projectId: input.projectId,
      createdAt: platform.now(),
      revokedAt: null,
    });
    return { url: previewUrl(platform, input.projectId, token), token };
  }
  return { url: previewUrl(platform, input.projectId) };
}

export async function revokePreviewLink(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly token: string },
) {
  await ownedProject(platform, principal, input.projectId);
  const share = await platform.shares.getActive(input.token);
  if (!share || share.projectId !== input.projectId) {
    throw new InvookError("E_NOT_FOUND", "That preview link is not active");
  }
  const revoked = await platform.shares.revoke(input.token, platform.now());
  if (!revoked) {
    throw new InvookError("E_NOT_FOUND", "That preview link is not active");
  }
  return { revoked: true as const };
}

export async function editTimeline(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly ops: Parameters<typeof compileOperations>[1];
    readonly baseRevision?: number;
    readonly dryRun?: boolean;
  },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  assertBaseRevision(project, input.baseRevision);
  const compiled = compileOperations(project.document, input.ops, platform.newId);
  const committed = await commit(platform, principal, project, compiled, input.dryRun === true);
  const warnings = await missingAssetWarnings(platform, committed.document);
  return {
    revision: committed.document.revision,
    previewUrl: previewUrl(platform, project.id),
    results: committed.results,
    warnings,
  };
}

export async function writeScene(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly sceneId?: string;
    readonly name: string;
    readonly files: readonly { readonly path: string; readonly content: string }[];
    readonly paramsSchema?: Record<string, JsonValue>;
    readonly duration?: number;
  },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const lint = input.files.flatMap((file) => lintSceneFile(file.path, file.content));
  const errors = lint.filter((finding) => finding.severity === "error");
  if (errors.length > 0) {
    throw new InvookError(
      "E_VALIDATION",
      errors.map((finding) => `${finding.path}: ${finding.message}`).join("; "),
      lint,
    );
  }
  const sceneId = input.sceneId ?? platform.newId("scn");
  const duration = Math.max(1, secondsToFrames(input.duration ?? 4, project.document.settings.fps));
  const operations: DocumentOperation[] = [];
  for (const file of input.files) {
    const hash = sha256Text(file.content);
    await platform.blobs.put(sceneKey(hash), new TextEncoder().encode(file.content), "text/plain");
    operations.push({
      type: "writeSceneFile",
      sceneId,
      name: input.name,
      path: file.path,
      hash,
      duration,
      ...(input.paramsSchema ? { paramsSchema: input.paramsSchema } : {}),
    });
  }
  const committed = await commit(platform, principal, project, operations, false);
  return {
    sceneId,
    revision: committed.document.revision,
    previewUrl: previewUrl(platform, project.id),
    lint,
  };
}

export async function patchScene(
  platform: Platform,
  principal: Principal,
  input: {
    readonly sceneId: string;
    readonly path: string;
    readonly edits: readonly { readonly oldText: string; readonly newText: string }[];
  },
) {
  const located = await findScene(platform, principal, input.sceneId);
  const file = located.scene.files.find((item) => item.path === input.path);
  if (!file) {
    throw new InvookError("E_NOT_FOUND", `Scene ${input.sceneId} has no file ${input.path}`);
  }
  const stored = await platform.blobs.get(sceneKey(file.hash));
  if (!stored) {
    throw new InvookError("E_CONFLICT", `Scene file ${input.path} is missing from storage`);
  }
  let content = new TextDecoder().decode(stored.body);
  for (const edit of input.edits) {
    const matches = content.split(edit.oldText).length - 1;
    if (matches !== 1) {
      throw new InvookError(
        "E_VALIDATION",
        `Expected one match for the text in ${input.path}, found ${matches}`,
      );
    }
    content = content.replace(edit.oldText, edit.newText);
  }
  const lint = lintSceneFile(input.path, content);
  if (lint.some((finding) => finding.severity === "error")) {
    throw new InvookError("E_VALIDATION", "The patched scene failed lint", lint);
  }
  const hash = sha256Text(content);
  await platform.blobs.put(sceneKey(hash), new TextEncoder().encode(content), "text/plain");
  const committed = await commit(
    platform,
    principal,
    located.project,
    [
      {
        type: "writeSceneFile",
        sceneId: located.scene.id,
        name: located.scene.name,
        path: input.path,
        hash,
        duration: located.scene.duration,
        ...(located.scene.paramsSchema ? { paramsSchema: located.scene.paramsSchema } : {}),
      },
    ],
    false,
  );
  return {
    sceneId: located.scene.id,
    revision: committed.document.revision,
    previewUrl: previewUrl(platform, located.project.id),
    lint,
  };
}

export async function readScene(
  platform: Platform,
  principal: Principal,
  input: { readonly sceneId: string; readonly path?: string },
) {
  const located = await findScene(platform, principal, input.sceneId);
  const selected = located.scene.files.filter((file) =>
    input.path ? file.path === input.path : true,
  );
  const files = [];
  for (const file of selected) {
    const stored = await platform.blobs.get(sceneKey(file.hash));
    files.push({
      path: file.path,
      hash: file.hash,
      content: stored ? new TextDecoder().decode(stored.body) : "",
    });
  }
  return { sceneId: located.scene.id, files };
}

export function listSceneLibraries() {
  return {
    libraries: [
      {
        name: "@invook/scene-kit",
        version: "0.0.0",
        licence: "Apache-2.0",
        importPath: "@invook/scene-kit",
      },
    ],
  };
}

export async function setSubtitles(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly trackId?: string;
    readonly cues?: readonly {
      readonly id?: string;
      readonly start: number;
      readonly end: number;
      readonly text: string;
    }[];
    readonly style?: {
      readonly fontFamily?: string;
      readonly fontSize?: number;
      readonly color?: string;
      readonly background?: string;
      readonly position?: "bottom" | "middle" | "top";
    };
    readonly burnIn?: boolean;
  },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const trackId = input.trackId ?? platform.newId("sub");
  const existing = project.document.subtitleTracks.find((track) => track.id === trackId);
  const fps = project.document.settings.fps;
  const operations: DocumentOperation[] = [];
  if (input.cues) {
    operations.push({
      type: "setSubtitleCues",
      track: {
        id: trackId,
        cues: input.cues.map((cue) => ({
          id: cue.id ?? platform.newId("cue"),
          start: secondsToFrames(cue.start, fps),
          end: secondsToFrames(cue.end, fps),
          text: cue.text,
        })),
        style: existing?.style ?? defaultSubtitleStyle,
        burnIn: input.burnIn ?? existing?.burnIn ?? true,
        ...(existing?.name ? { name: existing.name } : {}),
        ...(existing?.transcriptId ? { transcriptId: existing.transcriptId } : {}),
      },
    });
  }
  if (input.style) {
    if (!existing && !input.cues) {
      throw new InvookError("E_CONFLICT", `Subtitle track ${trackId} does not exist`);
    }
    const style = {
      ...(existing?.style ?? defaultSubtitleStyle),
      ...input.style,
    };
    operations.push({ type: "setSubtitleStyle", trackId, style });
  }
  if (operations.length === 0) {
    throw new InvookError("E_VALIDATION", "set_subtitles needs cues or a style");
  }
  const committed = await commit(platform, principal, project, operations, false);
  return {
    trackId,
    revision: committed.document.revision,
    previewUrl: previewUrl(platform, project.id),
  };
}

export async function undo(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly toRevision?: number },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  const head = project.document.revision;
  const target = input.toRevision ?? head - 1;
  if (target < 0 || target >= head) {
    throw new InvookError(
      "E_VALIDATION",
      `Cannot undo to revision ${target} from revision ${head}`,
    );
  }
  const inverses: DocumentOperation[] = [];
  for (let revision = head; revision > target; revision -= 1) {
    const row = await platform.projects.getRevision(project.id, revision);
    if (!row) {
      throw new InvookError("E_CONFLICT", `Revision ${revision} is missing from the log`);
    }
    inverses.push(...row.inverses.map((value) => value as DocumentOperation));
  }
  const committed = await commit(platform, principal, project, inverses, false);
  return { revision: committed.document.revision, previewUrl: previewUrl(platform, project.id) };
}

export async function listRevisions(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string; readonly limit?: number },
) {
  await ownedProject(platform, principal, input.projectId);
  const rows = await platform.projects.listRevisions(input.projectId, input.limit ?? 20);
  return {
    revisions: rows.map((row) => ({
      revision: row.revision,
      createdAt: row.createdAt,
      operations: row.ops.map((op) =>
        typeof op === "object" && op && "type" in op ? String(op.type) : "operation",
      ),
    })),
  };
}

function summarize(platform: Platform, project: ProjectRecord) {
  return {
    projectId: project.id,
    name: project.name,
    revision: project.document.revision,
    width: project.document.settings.width,
    height: project.document.settings.height,
    fps: framesPerSecond(project.document.settings.fps),
    durationFrames: projectDurationFrames(project.document),
    previewUrl: previewUrl(platform, project.id),
  };
}

function projectView(
  platform: Platform,
  project: ProjectRecord,
  detail: "summary" | "timeline" | "full",
) {
  if (detail === "summary") {
    return summarize(platform, project);
  }
  if (detail === "timeline") {
    return { settings: project.document.settings, tracks: project.document.tracks };
  }
  return project.document;
}

export function previewUrl(platform: Platform, projectId: string, token?: string): string {
  const url = new URL(`/p/${projectId}`, platform.previewPageOrigin ?? platform.appOrigin);
  if (token) {
    url.searchParams.set("token", token);
  }
  return url.toString();
}

export async function ownedProject(
  platform: Platform,
  principal: Principal,
  projectId: string,
): Promise<ProjectRecord> {
  const project = await platform.projects.get(projectId);
  if (!project || project.ownerId !== principal.userId) {
    throw new InvookError("E_NOT_FOUND", `Project ${projectId} does not exist`);
  }
  return project;
}

function assertBaseRevision(project: ProjectRecord, baseRevision: number | undefined) {
  if (baseRevision !== undefined && baseRevision !== project.document.revision) {
    throw new InvookError(
      "E_CONFLICT",
      `baseRevision ${baseRevision} does not match current revision ${project.document.revision}`,
    );
  }
}

async function commit(
  platform: Platform,
  principal: Principal,
  project: ProjectRecord,
  operations: readonly DocumentOperation[],
  dryRun: boolean,
) {
  const applied = applyOperations(project.document, operations);
  if (!applied.ok) {
    throw new InvookError(applied.code, applied.message);
  }
  if (dryRun) {
    return applied;
  }
  const saved = await platform.projects.append({
    id: project.id,
    expectedRevision: project.document.revision,
    document: applied.document,
    ops: jsonArray(operations),
    inverses: jsonArray(applied.inverses),
    authorId: principal.userId,
    now: platform.now(),
  });
  if (!saved.ok) {
    throw new InvookError(
      "E_CONFLICT",
      `Revision ${project.document.revision} is no longer current`,
    );
  }
  await platform.realtime.publish({
    topic: `project:${project.id}`,
    payload: { revision: applied.document.revision },
  });
  return applied;
}

function jsonArray(value: unknown): JsonValue[] {
  const json = toJson(value);
  return Array.isArray(json) ? json : [];
}

async function missingAssetWarnings(
  platform: Platform,
  document: ProjectDocument,
): Promise<string[]> {
  const warnings: string[] = [];
  for (const track of document.tracks) {
    for (const clip of track.clips) {
      if (
        clip.type === "video" ||
        clip.type === "audio" ||
        clip.type === "image" ||
        clip.type === "sequence"
      ) {
        const asset = await platform.assets.get(clip.assetId);
        if (!asset) {
          warnings.push(`Clip ${clip.id} references missing asset ${clip.assetId}`);
        }
      }
    }
  }
  return warnings;
}

async function findScene(platform: Platform, principal: Principal, sceneId: string) {
  let cursor: string | undefined;
  do {
    const page = await platform.projects.list({
      ownerId: principal.userId,
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    for (const project of page.projects) {
      const scene = project.document.scenes.find((item) => item.id === sceneId);
      if (scene) {
        return { project, scene };
      }
    }
    cursor = page.cursor;
  } while (cursor);
  throw new InvookError("E_NOT_FOUND", `Scene ${sceneId} does not exist`);
}

export function sceneKey(hash: string): string {
  return `scenes/${hash}`;
}

export function assetView(asset: AssetRecord) {
  return {
    assetId: asset.id,
    status: asset.status,
    kind: asset.kind,
    filename: asset.filename,
    durationFrames: asset.durationFrames,
    width: asset.width,
    height: asset.height,
    hasAudio: asset.hasAudio,
    hasAlpha: asset.hasAlpha,
    fps: asset.fps ? framesPerSecond(asset.fps) : null,
    frameCount: asset.frameCount,
    error: asset.error,
  };
}
