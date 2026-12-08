// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { createHash, randomBytes } from "node:crypto";
import type { Principal, ProjectRecord } from "@invook/ports";
import {
  PHONE_VIDEO_BYTES,
  PHONE_VIDEO_SECONDS,
  createProjectDocument,
  frameRate,
  framesPerSecond,
  permissions,
  type AssetRecord,
  type Permission,
} from "@invook/schema";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";

const ALL_PERMISSIONS: readonly Permission[] = permissions;

export function hashApiKey(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Local dev sign-ins start with this, so they are never mistaken for an agent's key. */
const DEV_KEY_PREFIX = "inv_dev_";

export function mintApiKey(kind: "key" | "dev" = "key"): {
  readonly token: string;
  readonly hash: string;
  readonly prefix: string;
} {
  let secret = randomBytes(32).toString("base64url");
  while (kind === "key" && secret.startsWith("dev_")) {
    secret = randomBytes(32).toString("base64url");
  }
  const token = kind === "dev" ? `${DEV_KEY_PREFIX}${secret}` : `inv_${secret}`;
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
    tokenKind: token.startsWith(DEV_KEY_PREFIX) ? "dev" : "api-key",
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
      maxUploadBytes: PHONE_VIDEO_BYTES,
      maxMediaSeconds: PHONE_VIDEO_SECONDS,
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

/** The email a local dev sign-in gets when it gives none. Never sent to a payment provider. */
export const LOCAL_DEV_EMAIL = "local@invook.dev";

export async function issueDevKey(
  platform: Platform,
  input: { readonly email?: string; readonly displayName?: string },
) {
  const userId = platform.newId("user");
  const now = platform.now();
  await platform.users.upsert({
    id: userId,
    email: input.email ?? LOCAL_DEV_EMAIL,
    displayName: input.displayName ?? "Local",
    createdAt: now,
  });
  const minted = mintApiKey("dev");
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

/**
 * A new API key for the signed-in person, with the permissions they hold now.
 * The token is shown once; only its hash is stored.
 */
export async function createApiKey(platform: Platform, principal: Principal) {
  const minted = mintApiKey();
  await platform.apiKeys.insert({
    id: platform.newId("key"),
    userId: principal.userId,
    hash: minted.hash,
    prefix: minted.prefix,
    permissions: principal.permissions,
    createdAt: platform.now(),
    expiresAt: null,
    revokedAt: null,
  });
  return { token: minted.token, prefix: minted.prefix };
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
  const url = new URL("/profile", platform.webOrigin);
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
  return { projectId: id, revision: 0 };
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
    projects: page.projects.map((project) => summarize(project)),
    ...(page.cursor ? { cursor: page.cursor } : {}),
  };
}

export async function getProject(
  platform: Platform,
  principal: Principal,
  input: { readonly projectId: string },
) {
  const project = await ownedProject(platform, principal, input.projectId);
  return summarize(project);
}

function summarize(project: ProjectRecord) {
  return {
    projectId: project.id,
    name: project.name,
    revision: project.document.revision,
    width: project.document.settings.width,
    height: project.document.settings.height,
    fps: framesPerSecond(project.document.settings.fps),
  };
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
