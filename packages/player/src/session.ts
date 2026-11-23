// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { applyOperations, describeActivity, type DocumentOperation } from "@invook/ops";
import type { ProjectDocument } from "@invook/schema";
import {
  resolve,
  type AssetResolver,
  type ProjectDocument as TimelineDocument,
  type RenderGraph,
} from "@invook/timeline";
import { createPatchBatch, PATCH_BATCH_MS, type PatchBatch } from "./batch.js";

export type LivePatch = {
  readonly revision: number;
  readonly ops: readonly DocumentOperation[];
  readonly actor: string;
  readonly createdAt: string;
};

export type ActivityItem = {
  readonly revision: number;
  readonly actor: string;
  readonly summary: string;
  readonly createdAt: string;
};

export type LiveSession = {
  push(patch: LivePatch): void;
  flush(): Promise<void>;
  document(): ProjectDocument;
  dispose(): void;
};

/**
 * Apply document patches, resolve, and hand the graph to the runtime.
 * Patches inside {@link PATCH_BATCH_MS} share one resolve.
 */
export function createLiveSession(options: {
  document: ProjectDocument;
  assets: AssetResolver;
  delayMs?: number;
  schedule(callback: () => void, delayMs: number): number;
  cancel(handle: number): void;
  applyGraph(graph: RenderGraph): Promise<void> | void;
  onDocument(document: ProjectDocument): void;
  onActivity(item: ActivityItem): void;
  onGap?(expected: number, received: number): void;
}): LiveSession {
  let document = options.document;
  let applying: Promise<void> = Promise.resolve();
  const batch: PatchBatch<LivePatch> = createPatchBatch({
    delayMs: options.delayMs ?? PATCH_BATCH_MS,
    schedule: options.schedule,
    cancel: options.cancel,
    apply(patches) {
      applying = applying.then(() => applyPatches(patches));
    },
  });

  async function applyPatches(patches: readonly LivePatch[]): Promise<void> {
    const ordered = [...patches].sort((left, right) => left.revision - right.revision);
    let changed = false;
    for (const patch of ordered) {
      if (patch.revision <= document.revision) {
        continue;
      }
      if (patch.revision !== document.revision + 1) {
        options.onGap?.(document.revision + 1, patch.revision);
        break;
      }
      const applied = applyOperations(document, patch.ops);
      if (!applied.ok) {
        throw new Error(applied.message);
      }
      document = applied.document;
      changed = true;
      options.onActivity({
        revision: patch.revision,
        actor: patch.actor,
        summary: describeActivity(patch.ops, document.settings.fps),
        createdAt: patch.createdAt,
      });
    }
    if (!changed) {
      return;
    }
    options.onDocument(document);
    const graph = resolve(document as unknown as TimelineDocument, options.assets);
    await options.applyGraph(graph);
  }

  return {
    push(patch) {
      batch.push(patch);
    },
    async flush() {
      batch.flush();
      await applying;
    },
    document: () => document,
    dispose() {
      batch.dispose();
    },
  };
}
