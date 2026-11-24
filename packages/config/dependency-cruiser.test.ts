// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { cruise } from "dependency-cruiser";
import { describe, expect, it } from "vitest";
import config from "./dependency-cruiser.cjs";

type Dependency = { module: string; resolved: string };
type Module = { source: string; dependencies: Dependency[] };

async function dependenciesOf(files: string[]): Promise<Module[]> {
  const result = await cruise(files, {
    ...config.options,
    ruleSet: { forbidden: config.forbidden },
    validate: true,
  });
  const output = result.output;
  if (typeof output === "string" || !output.modules) {
    throw new Error("dependency-cruiser did not return a module graph");
  }
  return output.modules as Module[];
}

function resolved(modules: Module[], source: string, specifier: string): string {
  const module = modules.find((entry) => entry.source === source);
  const dependency = module?.dependencies.find((entry) => entry.module === specifier);
  return dependency?.resolved ?? "";
}

describe("dependency-cruiser graph", () => {
  it("keeps published dist dependencies and workspace source edges", async () => {
    const modules = await dependenciesOf([
      "apps/api/src/app.ts",
      "apps/web/src/App.tsx",
      "apps/web/vite.config.ts",
      "packages/core/src/index.ts",
    ]);

    expect(resolved(modules, "apps/api/src/app.ts", "hono")).toMatch(/node_modules\/hono\/dist\//);
    expect(resolved(modules, "apps/web/src/App.tsx", "@tanstack/react-router")).toMatch(
      /node_modules\/@tanstack\/react-router\/dist\//,
    );
    expect(resolved(modules, "apps/web/vite.config.ts", "vite")).toMatch(
      /node_modules\/vite\/dist\//,
    );
    expect(resolved(modules, "packages/core/src/index.ts", "@invook/ports")).toMatch(
      /^packages\/ports\/src\//,
    );
    expect(resolved(modules, "packages/core/src/index.ts", "@invook/schema")).toMatch(
      /^packages\/schema\/src\//,
    );
  });
});
