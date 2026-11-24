// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { operationByTool } from "@invook/contract";
import type { Principal } from "@invook/ports";
import { completeUpload, createUpload, getAsset, listAssets } from "./assets.js";
import { dropCutSpan, exportCut, trimCut } from "./cut.js";
import { InvookError } from "./errors.js";
import type { Platform } from "./platform.js";
import { createProject, getProject, listProjects, updateProfile, whoami } from "./services.js";

export async function callOperation(
  platform: Platform,
  principal: Principal,
  tool: string,
  raw: unknown,
): Promise<unknown> {
  const definition = operationByTool(tool);
  if (!definition) {
    throw new InvookError("E_NOT_FOUND", `Unknown tool ${tool}`);
  }
  if (definition.permission && !principal.permissions.includes(definition.permission)) {
    throw new InvookError("E_FORBIDDEN", `Missing permission ${definition.permission}`);
  }
  const input = definition.input.parse(raw);
  const result = await route(platform, principal, definition.tool, input);
  return definition.output.parse(result);
}

async function route(
  platform: Platform,
  principal: Principal,
  tool: string,
  input: unknown,
): Promise<unknown> {
  switch (tool) {
    case "whoami":
      return whoami(platform, principal);
    case "update_profile":
      return updateProfile(platform, principal, input as Parameters<typeof updateProfile>[2]);
    case "trim":
      return trimCut(platform, principal, input as Parameters<typeof trimCut>[2]);
    case "drop_span":
      return dropCutSpan(platform, principal, input as Parameters<typeof dropCutSpan>[2]);
    case "export_cut":
      return exportCut(platform, principal, input as Parameters<typeof exportCut>[2]);
    case "list_projects":
      return listProjects(platform, principal, input as Parameters<typeof listProjects>[2]);
    case "create_project":
      return createProject(platform, principal, input as Parameters<typeof createProject>[2]);
    case "get_project":
      return getProject(platform, principal, input as Parameters<typeof getProject>[2]);
    case "create_upload":
      return createUpload(platform, principal, input as Parameters<typeof createUpload>[2]);
    case "complete_upload":
      return completeUpload(platform, principal, input as Parameters<typeof completeUpload>[2]);
    case "list_assets":
      return listAssets(platform, principal, input as Parameters<typeof listAssets>[2]);
    case "get_asset":
      return getAsset(platform, principal, input as Parameters<typeof getAsset>[2]);
    default:
      throw new InvookError("E_NOT_FOUND", `Unknown tool ${tool}`);
  }
}
