// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { execFileSync } from "node:child_process";

function git(args) {
  return execFileSync("git", args, { encoding: "utf8" }).trim();
}

function hasRef(ref) {
  try {
    git(["rev-parse", "--verify", "--quiet", ref]);
    return true;
  } catch {
    return false;
  }
}

const explicitRange = process.env.DCO_RANGE;
const base = process.env.DCO_BASE;
let range = explicitRange;
if (!range) {
  if (base && hasRef(base)) {
    range = `${base}..HEAD`;
  } else if (hasRef("origin/main")) {
    range = "origin/main..HEAD";
  } else {
    range = "HEAD";
  }
}

const output = git(["log", "--no-merges", "--format=%H%x1f%s%x1f%b%x1e", range]);
if (!output) {
  console.log("DCO: no commits to check.");
  process.exit(0);
}

const signOff = /^Signed-off-by: .+ <[^>\s]+>$/m;
const missing = [];
for (const entry of output.split("\x1e")) {
  const trimmed = entry.trim();
  if (!trimmed) {
    continue;
  }
  const [sha, subject, body = ""] = trimmed.split("\x1f");
  if (!signOff.test(`${subject}\n${body}`)) {
    missing.push(`${sha} ${subject}`);
  }
}

if (missing.length > 0) {
  console.error("Commits are missing a Developer Certificate of Origin sign-off.");
  console.error("Add one with git commit -s.");
  for (const line of missing) {
    console.error(`  ${line}`);
  }
  process.exit(1);
}

console.log(`DCO: signed-off commits in ${range} are valid.`);
