// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { spawnSync } from "node:child_process";

const projectConfig = "packages/config/dependency-cruiser.cjs";
const fixtureConfig = "packages/config/dependency-cruiser.fixtures.cjs";

function cruise(config, targets) {
  const result = spawnSync(
    "pnpm",
    ["exec", "depcruise", "--config", config, "--output-type", "err", ...targets],
    { encoding: "utf8" },
  );
  return {
    status: result.status ?? 1,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`.trim(),
  };
}

const project = cruise(projectConfig, ["apps", "packages", "functions", "infra"]);
if (project.status !== 0) {
  console.error("Architecture rules failed on the workspace:");
  console.error(project.output);
  process.exit(1);
}

const fixtures = [
  {
    file: "packages/schema/fixtures/imports-adapter.ts",
    rules: ["domain-not-to-outer-layer", "only-apps-depend-on-adapters"],
  },
  {
    file: "packages/core/fixtures/imports-adapter.ts",
    rules: ["core-not-to-adapter", "only-apps-depend-on-adapters"],
  },
  {
    file: "packages/adapters/storage-s3/fixtures/imports-other-adapter.ts",
    rules: ["adapter-not-to-other-adapter"],
  },
];

for (const fixture of fixtures) {
  const result = cruise(fixtureConfig, [fixture.file]);
  const matched = fixture.rules.some((rule) => result.output.includes(rule));
  if (result.status === 0 || !matched) {
    console.error(`Expected ${fixture.file} to violate ${fixture.rules.join(" or ")}.`);
    console.error(result.output);
    process.exit(1);
  }
}

console.log("Architecture rules passed, and the forbidden-import fixtures were rejected.");
