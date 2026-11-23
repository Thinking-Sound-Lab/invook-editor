// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

export const packageId = "@invook/scene-kit" as const;

export {
  cubicBezier,
  cssEasing,
  easeIn,
  easeInOut,
  easeOut,
  easingByName,
  linear,
} from "./easing.js";
export type { Easing } from "./easing.js";
export { defineScene, isSceneModuleDefinition, mergeParams } from "./define-scene.js";
export type { ParamField, SceneContext, SceneModuleDefinition } from "./define-scene.js";
export { interpolate } from "./interpolate.js";
export type { Extrapolate, InterpolateOptions } from "./interpolate.js";
export { createRandom, hashSeed, randomAt } from "./random.js";
export type { SeededRandom } from "./random.js";
export { splitText } from "./split-text.js";
export { spring } from "./spring.js";
export type { SpringConfig, SpringOptions } from "./spring.js";
export { timeline } from "./timeline.js";
export type { SceneTimeline, TweenOptions, TweenProps } from "./timeline.js";
export {
  ALLOWED_LIBRARY_LICENCES,
  listSceneLibraries,
  sceneLibraries,
} from "./libraries/manifest.js";
export type { SceneLibraryInfo, SceneLibraryLicence } from "./libraries/manifest.js";
export {
  currentClock,
  publishClock,
  registerSeekable,
  seekLibraries,
} from "./libraries/registry.js";
export type { SceneLibraryClock } from "./libraries/registry.js";
