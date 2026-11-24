// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

/**
 * Runs `reuse lint` and applies the REUSE rule that VCS-ignored files are not
 * covered. reuse 6.3.0 asks Git for ignored paths with `--no-empty-directory`.
 * Git 2.43 omits nested ignored directories from that listing, so `dist/`,
 * `.next/`, and package `node_modules/` are scanned after a build. This script
 * drops findings on paths Git ignores when that flag is left off.
 */

import { execFileSync, spawnSync } from "node:child_process";

function ignoredPaths() {
  const listing = execFileSync(
    "git",
    ["ls-files", "--exclude-standard", "--ignored", "--others", "--directory", "-z"],
    { encoding: "utf8" },
  );
  return listing
    .split("\0")
    .filter(Boolean)
    .map((entry) => entry.replace(/\/$/, ""));
}

function isGitIgnored(file, prefixes) {
  return prefixes.some((prefix) => file === prefix || file.startsWith(`${prefix}/`));
}

function mentions(expression, identifier) {
  return expression.split(/[^A-Za-z0-9.+-]+/).includes(identifier);
}

const result = spawnSync("reuse", ["lint", "--json"], {
  encoding: "utf8",
  maxBuffer: 128 * 1024 * 1024,
});

if (result.error) {
  console.error("reuse is not available. Install the pinned tool with: pip install reuse==6.3.0");
  console.error(result.error.message);
  process.exit(1);
}

let report;
try {
  report = JSON.parse(result.stdout);
} catch {
  console.error(result.stderr || result.stdout);
  console.error("reuse lint did not return JSON.");
  process.exit(result.status ?? 1);
}

const prefixes = ignoredPaths();
const files = report.files.filter((file) => !isGitIgnored(file.path, prefixes));
const ignoredFileCount = report.files.length - files.length;
const problems = [];

const missingCopyright = files.filter((file) => file.copyrights.length === 0);
const missingLicensing = files.filter((file) => file.spdx_expressions.length === 0);
if (missingCopyright.length > 0 || missingLicensing.length > 0) {
  const paths = [
    ...new Set([...missingCopyright, ...missingLicensing].map((file) => file.path)),
  ].sort();
  problems.push(
    `Missing copyright or licensing information:\n${paths.map((p) => `  ${p}`).join("\n")}`,
  );
}

const invalid = files.filter((file) => file.spdx_expressions.some((entry) => !entry.is_valid));
if (invalid.length > 0) {
  problems.push(`Invalid SPDX expressions:\n${invalid.map((file) => `  ${file.path}`).join("\n")}`);
}

for (const identifier of report.non_compliant.missing_licenses) {
  const users = files.filter((file) =>
    file.spdx_expressions.some((entry) => mentions(entry.value, identifier)),
  );
  if (users.length > 0) {
    problems.push(
      `Missing licence ${identifier}, used by:\n${users.map((file) => `  ${file.path}`).join("\n")}`,
    );
  }
}

for (const identifier of report.non_compliant.deprecated_licenses) {
  const users = files.filter((file) =>
    file.spdx_expressions.some((entry) => mentions(entry.value, identifier)),
  );
  if (users.length > 0) {
    problems.push(`Deprecated licence ${identifier} is used by covered files.`);
  }
}

for (const identifier of report.non_compliant.bad_licenses) {
  const users = files.filter((file) =>
    file.spdx_expressions.some((entry) => mentions(entry.value, identifier)),
  );
  if (users.length > 0) {
    problems.push(`Licence ${identifier} is not valid SPDX and is used by covered files.`);
  }
}

const unused = report.non_compliant.unused_licenses.filter((file) => !isGitIgnored(file, prefixes));
if (unused.length > 0) {
  problems.push(`Unused licence files:\n${unused.map((file) => `  ${file}`).join("\n")}`);
}

const bare = report.non_compliant.licenses_without_extension.filter(
  (file) => !isGitIgnored(file, prefixes),
);
if (bare.length > 0) {
  problems.push(
    `Licence files without an extension:\n${bare.map((file) => `  ${file}`).join("\n")}`,
  );
}

const readErrors = report.non_compliant.read_errors.filter((file) => !isGitIgnored(file, prefixes));
if (readErrors.length > 0) {
  problems.push(`Could not read:\n${readErrors.map((file) => `  ${file}`).join("\n")}`);
}

if (problems.length > 0) {
  console.error(problems.join("\n\n"));
  process.exit(1);
}

const used = [
  ...new Set(files.flatMap((file) => file.spdx_expressions.map((entry) => entry.value))),
].sort();
console.log(
  `REUSE: ${files.length} covered files, ${ignoredFileCount} VCS-ignored files skipped. Licences: ${used.join(", ")}.`,
);
