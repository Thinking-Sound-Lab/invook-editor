// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { packageId as contractPackageId } from "@invook/contract";
import { packageId as sdkPackageId } from "@invook/sdk";

export const composition = {
  contract: contractPackageId,
  sdk: sdkPackageId,
} as const;

const help = `invook — Invook command line

Usage:
  invook --help
  invook --version

Commands are added with the platform milestone.
`;

export function readVersion(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packageJson = JSON.parse(readFileSync(join(here, "../package.json"), "utf8")) as {
    version: string;
  };
  return packageJson.version;
}

export function run(argv: readonly string[]): {
  readonly exitCode: number;
  readonly stdout: string;
} {
  if (argv.length === 0 || argv.includes("--help") || argv.includes("-h")) {
    return { exitCode: 0, stdout: help };
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    return { exitCode: 0, stdout: `${readVersion()}\n` };
  }
  return { exitCode: 1, stdout: `Unknown command.\n\n${help}` };
}
