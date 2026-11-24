// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export type ParamField = {
  type: "string" | "number" | "boolean" | "number[]" | "string[]" | "color";
  default: unknown;
};

export type SceneContext = {
  root: ShadowRoot;
  params: Readonly<Record<string, unknown>>;
  assets: {
    url(assetId: string): string;
  };
  /** Clip length in seconds. */
  duration: number;
  fps: number;
  /** Local frame, updated on every seek before `onFrame`. */
  frame: number;
  /** Local time in seconds, updated on every seek. */
  time: number;
  random: () => number;
  onFrame: (callback: (time: number) => void | Promise<void>) => void;
};

export type SceneModuleDefinition = {
  /** Authored length in seconds. The clip duration on the timeline is what plays. */
  duration: number;
  params?: Record<string, ParamField>;
  setup: (context: SceneContext) => void | Promise<void>;
};

export function defineScene(definition: SceneModuleDefinition): SceneModuleDefinition {
  return definition;
}

export function isSceneModuleDefinition(value: unknown): value is SceneModuleDefinition {
  if (!value || typeof value !== "object") return false;
  const record = value as { duration?: unknown; setup?: unknown };
  return typeof record.duration === "number" && typeof record.setup === "function";
}

export function mergeParams(
  fields: Record<string, ParamField> | undefined,
  overrides: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(fields ?? {})) {
    params[key] =
      overrides && Object.prototype.hasOwnProperty.call(overrides, key)
        ? overrides[key]
        : field.default;
  }
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (!Object.prototype.hasOwnProperty.call(params, key)) params[key] = value;
  }
  return params;
}
