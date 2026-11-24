// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Scene libraries shipped with the kit. Versions match the package
 * dependencies. They are pinned npm packages and bundled into the runtime;
 * the repository does not commit their source.
 */
export type SceneLibraryLicence = "MIT" | "ISC";

export type SceneLibraryInfo = {
  name: string;
  version: string;
  licence: SceneLibraryLicence;
  sourceUrl: string;
  importPath: string;
};

export const sceneLibraries = [
  {
    name: "animejs",
    version: "4.5.0",
    licence: "MIT",
    sourceUrl: "https://github.com/juliangarnier/anime",
    importPath: "animejs",
  },
  {
    name: "motion",
    version: "14.14.0",
    licence: "MIT",
    sourceUrl: "https://github.com/motiondivision/motion",
    importPath: "motion",
  },
  {
    name: "lottie-web",
    version: "5.13.0",
    licence: "MIT",
    sourceUrl: "https://github.com/airbnb/lottie-web",
    importPath: "lottie-web",
  },
  {
    name: "three",
    version: "0.187.0",
    licence: "MIT",
    sourceUrl: "https://github.com/mrdoob/three.js",
    importPath: "three",
  },
  {
    name: "d3",
    version: "7.9.2",
    licence: "ISC",
    sourceUrl: "https://github.com/d3/d3",
    importPath: "d3",
  },
] as const satisfies readonly SceneLibraryInfo[];

export function listSceneLibraries(): readonly SceneLibraryInfo[] {
  return sceneLibraries;
}

export const ALLOWED_LIBRARY_LICENCES = [
  "Apache-2.0",
  "MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
] as const;
