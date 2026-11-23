// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import type { ProjectSettings, Transform } from "./document.js";

export function defaultTransform(settings: ProjectSettings): Transform {
  return {
    x: settings.width / 2,
    y: settings.height / 2,
    width: settings.width,
    height: settings.height,
    rotation: 0,
    scaleX: 1,
    scaleY: 1,
    anchorX: 0.5,
    anchorY: 0.5,
  };
}

export function resolveTransform(
  settings: ProjectSettings,
  partial: Partial<Transform> | undefined,
): Transform {
  const base = defaultTransform(settings);
  if (!partial) return base;
  return {
    x: partial.x ?? base.x,
    y: partial.y ?? base.y,
    width: partial.width ?? base.width,
    height: partial.height ?? base.height,
    rotation: partial.rotation ?? base.rotation,
    scaleX: partial.scaleX ?? base.scaleX,
    scaleY: partial.scaleY ?? base.scaleY,
    anchorX: partial.anchorX ?? base.anchorX,
    anchorY: partial.anchorY ?? base.anchorY,
  };
}
