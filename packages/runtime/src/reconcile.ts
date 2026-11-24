// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { RenderGraph, VisualLayer } from "@invook/timeline";

/**
 * How a new render graph lines up with the one on screen, by clip id.
 * The runtime keeps the DOM node for `keep`, builds a new one for `remount`
 * and `add`, and drops `remove`. Moved and restyled clips stay in `keep`.
 * A scene is remounted only when its files or parameters changed.
 */
export type ClipReconcile = {
  readonly keep: readonly string[];
  readonly remount: readonly string[];
  readonly add: readonly string[];
  readonly remove: readonly string[];
};

export function reconcileByClipId(previous: RenderGraph, next: RenderGraph): ClipReconcile {
  const prior = new Map(previous.layers.map((layer) => [layer.id, layer]));
  const nextIds = new Set(next.layers.map((layer) => layer.id));
  const keep: string[] = [];
  const remount: string[] = [];
  const add: string[] = [];
  const remove: string[] = [];
  for (const layer of next.layers) {
    const old = prior.get(layer.id);
    if (!old) {
      add.push(layer.id);
      continue;
    }
    if (sameMount(old, layer, previous, next)) {
      keep.push(layer.id);
    } else {
      remount.push(layer.id);
    }
  }
  for (const layer of previous.layers) {
    if (!nextIds.has(layer.id)) {
      remove.push(layer.id);
    }
  }
  return { keep, remount, add, remove };
}

function sameMount(
  left: VisualLayer,
  right: VisualLayer,
  previous: RenderGraph,
  next: RenderGraph,
): boolean {
  if (left.kind !== right.kind) {
    return false;
  }
  if (left.kind === "scene" && right.kind === "scene") {
    return (
      left.sceneId === right.sceneId &&
      stable(left.params) === stable(right.params) &&
      sceneFiles(previous, left.sceneId) === sceneFiles(next, right.sceneId)
    );
  }
  if (left.kind === "image" && right.kind === "image") {
    return sameAsset(left.url, right.url) && left.hasAlpha === right.hasAlpha;
  }
  if (left.kind === "video" && right.kind === "video") {
    return sameAsset(left.url, right.url) && left.hasAlpha === right.hasAlpha;
  }
  if (left.kind === "sequence" && right.kind === "sequence") {
    return (
      sameAsset(left.url, right.url) &&
      left.hasAlpha === right.hasAlpha &&
      left.frameCount === right.frameCount &&
      left.atEnd === right.atEnd
    );
  }
  return true;
}

/**
 * The stored object a URL names. A presigned download puts a fresh signature
 * in the query string; that query is not a different file.
 */
export function assetIdentity(url: string): string {
  const query = url.indexOf("?");
  const hash = url.indexOf("#");
  let end = url.length;
  if (query !== -1) {
    end = query;
  }
  if (hash !== -1 && hash < end) {
    end = hash;
  }
  return url.slice(0, end);
}

function sameAsset(left: string, right: string): boolean {
  return assetIdentity(left) === assetIdentity(right);
}

function sceneFiles(graph: RenderGraph, sceneId: string): string {
  const scene = graph.scenes.find((item) => item.id === sceneId);
  if (!scene) {
    return "";
  }
  return scene.files.map((file) => `${file.path}:${file.hash}`).join("|");
}

function stable(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value) ?? "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stable(item)).join(",")}]`;
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stable(record[key])}`)
    .join(",")}}`;
}
