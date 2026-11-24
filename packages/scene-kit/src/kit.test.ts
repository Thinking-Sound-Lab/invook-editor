// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cubicBezier, easeInOut } from "./easing.js";
import { interpolate } from "./interpolate.js";
import { ALLOWED_LIBRARY_LICENCES, listSceneLibraries } from "./libraries/manifest.js";
import { bindAnimationFactory } from "./libraries/bind.js";
import { seekLibraries } from "./libraries/registry.js";
import { createRandom, randomAt } from "./random.js";
import { spring } from "./spring.js";

describe("scene-kit maths", () => {
  it("interpolates and clamps", () => {
    expect(interpolate(1, [0, 2], [0, 100])).toBe(50);
    expect(interpolate(-1, [0, 2], [10, 20])).toBe(10);
    expect(interpolate(4, [0, 2], [10, 20], { extrapolateRight: "extend" })).toBe(30);
  });

  it("eases the middle of a range", () => {
    const eased = interpolate(1, [0, 2], [0, 100], { easing: easeInOut });
    expect(eased).toBe(50);
    expect(cubicBezier(0.4, 0, 0.2, 1)(0)).toBe(0);
    expect(cubicBezier(0.4, 0, 0.2, 1)(1)).toBe(1);
  });

  it("samples a spring from rest", () => {
    expect(spring({ frame: 0, fps: 30 })).toBeCloseTo(0);
    const later = spring({ frame: 30, fps: 30 });
    expect(later).toBeGreaterThan(0.5);
    expect(later).toBeLessThan(1.2);
  });

  it("draws the same random value for the same seed, index and frame", () => {
    expect(randomAt(5, 2)).toBe(randomAt(5, 2));
    const first = createRandom(9);
    const second = createRandom(9);
    first.reset(4);
    second.reset(4);
    expect(first.next()).toBe(second.next());
    first.reset(4);
    second.reset(4);
    expect(first.next()).toBe(second.next());
  });
});

describe("scene libraries", () => {
  it("lists the allowlisted libraries and no GSAP", () => {
    const libraries = listSceneLibraries();
    expect(libraries.map((library) => library.importPath)).toEqual([
      "animejs",
      "motion",
      "lottie-web",
      "three",
      "d3",
    ]);
    for (const library of libraries) {
      expect(ALLOWED_LIBRARY_LICENCES).toContain(library.licence);
      expect(library.name.toLowerCase()).not.toContain("gsap");
    }
  });

  it("pins the same versions as the package dependencies", () => {
    const packageJson = JSON.parse(
      readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    for (const library of listSceneLibraries()) {
      expect(packageJson.dependencies[library.importPath]).toBe(library.version);
    }
  });

  it("seeks every animation a factory created", () => {
    const created: { time: number; pause: () => void; seek: (time: number) => void }[] = [];
    const bound = bindAnimationFactory(() => {
      const animation = {
        time: 0,
        pause() {},
        seek(time: number) {
          this.time = time;
        },
      };
      created.push(animation);
      return animation;
    }, "ms");
    bound.create();
    bound.create();
    seekLibraries({ timeMs: 250, fps: 24 });
    expect(created[0]?.time).toBe(250);
    expect(created[1]?.time).toBe(250);
  });
});
