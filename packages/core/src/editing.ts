// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { Principal } from "@invook/ports";
import type { AssetRecord, ProjectEditing } from "@invook/schema";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";
import { ownedProject } from "./services.js";

/** A project's editing state and the document revision it was read at. */
export type EditingState = {
  readonly projectId: string;
  readonly revision: number;
  readonly editing: ProjectEditing;
};

/** Read what an agent has edited in a project. A project nobody has edited has no sources yet. */
export async function readEditing(
  platform: Platform,
  principal: Principal,
  projectId: string,
): Promise<EditingState> {
  const project = await ownedProject(platform, principal, projectId);
  return {
    projectId,
    revision: project.document.revision,
    editing: project.document.editing ?? { sources: [], timeline: null },
  };
}

/**
 * Save the editing state as the next document revision. It fails with
 * E_CONFLICT when someone else saved since `expectedRevision` was read.
 */
export async function saveEditing(
  platform: Platform,
  principal: Principal,
  input: {
    readonly projectId: string;
    readonly expectedRevision: number;
    readonly editing: ProjectEditing;
  },
): Promise<EditingState> {
  const project = await ownedProject(platform, principal, input.projectId);
  const revision = input.expectedRevision + 1;
  const saved = await platform.projects.append({
    id: project.id,
    expectedRevision: input.expectedRevision,
    document: { ...project.document, revision, editing: input.editing },
    ops: [{ op: "save_editing", timelineRevision: input.editing.timeline?.revision ?? null }],
    inverses: [],
    authorId: principal.userId,
    now: platform.now(),
  });
  if (!saved.ok) {
    throw new InvookError(
      "E_CONFLICT",
      "The project changed while this edit ran. Read it again and retry.",
    );
  }
  return { projectId: project.id, revision, editing: input.editing };
}

/**
 * Videos made by Invook rather than uploaded: renders, and the trims and joins
 * the removed one-shot cut tools saved. Their file name carries their own
 * asset id, which an upload's name cannot, because the id is made after the
 * name is given.
 */
export function isMadeVideo(asset: AssetRecord): boolean {
  return ["trim", "join", "cut"].some((role) => asset.filename === `${role}-${asset.id}.mp4`);
}
