// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { planRender, type RenderPlan } from "@invook/renderer";
import type { ProjectDocument } from "@invook/schema";
import { sceneUsesWebGL } from "@invook/scene-lint";
import { resolve, type ProjectDocument as TimelineDocument } from "@invook/timeline";

/**
 * `@invook/timeline` and `@invook/schema` describe the same document version.
 * They are separate types, so the cast is the boundary. The planner does not
 * read scene bytes; WebGL is detected from the file text because the document
 * has no flag for it.
 */
export function planDocumentRender(
  document: ProjectDocument,
  sceneText: readonly { readonly id: string; readonly content: string }[],
): RenderPlan {
  const graph = resolve(document as unknown as TimelineDocument, () => undefined);
  const webglSceneIds = sceneText
    .filter((scene) => sceneUsesWebGL(scene.content))
    .map((scene) => scene.id);
  return planRender(graph, { webglSceneIds });
}
