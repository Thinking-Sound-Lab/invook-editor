// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Interim dependency licence gate from the design document, section 15.8.
 * Lists every licence in the lockfile and fails when one is outside the
 * allowlist. It does not call GitHub. A scene-library manifest is checked
 * the same way once packages/scene-kit/libraries.json exists.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const ALLOWED_LICENCES = new Set([
  "Apache-2.0",
  "MIT",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
  "MPL-2.0",
  "OFL-1.1",
  "CC-BY-4.0",
  "BlueOak-1.0.0",
]);

function unwrap(expression) {
  let value = expression.trim();
  for (;;) {
    if (!value.startsWith("(") || !value.endsWith(")")) return value;
    let depth = 0;
    let wrapsAll = true;
    for (let index = 0; index < value.length; index += 1) {
      if (value[index] === "(") depth += 1;
      else if (value[index] === ")") depth -= 1;
      if (depth === 0 && index < value.length - 1) {
        wrapsAll = false;
        break;
      }
    }
    if (!wrapsAll || depth !== 0) return value;
    value = value.slice(1, -1).trim();
  }
}

function splitOperator(expression, operator) {
  const token = ` ${operator} `;
  const parts = [];
  let depth = 0;
  let start = 0;
  const upper = expression.toUpperCase();
  for (let index = 0; index < expression.length; index += 1) {
    const character = expression[index];
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    else if (depth === 0 && upper.startsWith(token, index)) {
      parts.push(expression.slice(start, index).trim());
      index += token.length - 1;
      start = index + 1;
    }
  }
  parts.push(expression.slice(start).trim());
  return parts.filter(Boolean);
}

export function licenceAllowed(expression) {
  const value = unwrap(expression);
  if (!value || /^(unknown|unlicensed)$/i.test(value)) return false;
  const orParts = splitOperator(value, "OR");
  if (orParts.length > 1) return orParts.some(licenceAllowed);
  const andParts = splitOperator(value, "AND");
  if (andParts.length > 1) return andParts.every(licenceAllowed);
  if (splitOperator(value, "WITH").length > 1) return false;
  return ALLOWED_LICENCES.has(value);
}

function readLockfileLicences() {
  const output = execFileSync("pnpm", ["licenses", "list", "--json"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  const grouped = JSON.parse(output);
  const rows = [];
  for (const [expression, packages] of Object.entries(grouped)) {
    for (const pkg of packages) {
      rows.push({
        name: pkg.name,
        version: pkg.versions?.[0] ?? "",
        expression: pkg.license || expression,
      });
    }
  }
  return rows;
}

function readSceneLibraries() {
  const path = resolve(root, "packages/scene-kit/libraries.json");
  if (!existsSync(path)) return [];
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  const libraries = manifest.libraries ?? manifest;
  if (!Array.isArray(libraries)) {
    throw new Error("packages/scene-kit/libraries.json must contain a libraries array.");
  }
  return libraries.map((library) => ({
    name: library.name,
    version: library.version ?? "",
    expression: library.licence || library.license || "",
  }));
}

function violations(rows) {
  return rows.filter((row) => !licenceAllowed(row.expression));
}

function report(label, rows) {
  const rejected = violations(rows);
  if (rejected.length === 0) {
    console.log(`${label}: ${rows.length} on the allowlist.`);
    return 0;
  }
  console.error(`${label}: ${rejected.length} outside the allowlist.`);
  for (const row of rejected) {
    console.error(`  ${row.name}@${row.version} ${row.expression || "(no licence)"}`);
  }
  return 1;
}

function main() {
  const lockfile = report("Lockfile", readLockfileLicences());
  const manifest = resolve(root, "packages/scene-kit/libraries.json");
  if (!existsSync(manifest)) {
    console.log("Scene libraries: no manifest yet.");
    if (lockfile) process.exit(1);
    return;
  }
  const libraries = report("Scene libraries", readSceneLibraries());
  if (lockfile || libraries) process.exit(1);
}

const invokedDirectly =
  process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) main();
