#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 Invook contributors
# SPDX-License-Identifier: Apache-2.0

# Download the pinned sources, check the recorded sha256, and build the image.
# --verify-only checks the archives and does not need Docker.

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
verify_only=0
if [[ "${1:-}" == "--verify-only" ]]; then
  verify_only=1
elif [[ $# -gt 0 ]]; then
  echo "Usage: $0 [--verify-only]" >&2
  exit 2
fi

cache="${INVOOK_FFMPEG_CACHE:-${root}/.cache}"
mkdir -p "${cache}"

node --input-type=module <<EOF
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";

const pins = JSON.parse(await readFile("${root}/pins.json", "utf8"));
const cache = "${cache}";
const entries = [
  ["ffmpeg", pins.ffmpeg],
  ["libvpx", pins.libvpx],
  ["x264", pins.x264],
];

for (const [name, pin] of entries) {
  const file = cache + "/" + name + ".tar";
  const existing = await hash(file).catch(() => "");
  if (existing !== pin.sha256) {
    await new Promise((resolve, reject) => {
      const child = spawn(
        "curl",
        ["-fsSL", "-A", "invook-ffmpeg-build", "-o", file, pin.url],
        { stdio: "inherit" },
      );
      child.on("error", reject);
      child.on("exit", (code) => {
        if (code === 0) resolve();
        else reject(new Error("Could not download " + pin.url + " (curl " + code + ")."));
      });
    });
  }
  const digest = await hash(file);
  if (digest !== pin.sha256) {
    throw new Error(name + " checksum mismatch. Expected " + pin.sha256 + ", got " + digest);
  }
  process.stdout.write(name + " " + digest + "\\n");
}

function hash(path) {
  return new Promise((resolve, reject) => {
    const digest = createHash("sha256");
    const stream = createReadStream(path);
    stream.on("error", reject);
    stream.on("data", (chunk) => digest.update(chunk));
    stream.on("end", () => resolve(digest.digest("hex")));
  });
}
EOF

if [[ "${verify_only}" == "1" ]]; then
  exit 0
fi

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is not available. The checksums were verified. Re-run this script where Docker can build the image." >&2
  exit 1
fi

lgpl="${INVOOK_FFMPEG_LGPL_ONLY:-0}"
if [[ "${lgpl}" == "1" ]]; then
  label="LGPL-2.1-or-later"
  tag="invook-ffmpeg:8.1.3-lgpl"
else
  label="GPL-2.0-or-later"
  tag="invook-ffmpeg:8.1.3"
fi

node --input-type=module <<EOF
import { readFile } from "node:fs/promises";
const pins = JSON.parse(await readFile("${root}/pins.json", "utf8"));
const args = [
  "build",
  "--build-arg", "FFMPEG_URL=" + pins.ffmpeg.url,
  "--build-arg", "FFMPEG_SHA256=" + pins.ffmpeg.sha256,
  "--build-arg", "X264_URL=" + pins.x264.url,
  "--build-arg", "X264_SHA256=" + pins.x264.sha256,
  "--build-arg", "LIBVPX_URL=" + pins.libvpx.url,
  "--build-arg", "LIBVPX_SHA256=" + pins.libvpx.sha256,
  "--build-arg", "INVOOK_FFMPEG_LGPL_ONLY=${lgpl}",
  "--build-arg", "LICENSE_LABEL=${label}",
  "-t", "${tag}",
  "${root}",
];
const { spawn } = await import("node:child_process");
const child = spawn("docker", args, { stdio: "inherit" });
child.on("exit", (code) => process.exit(code ?? 1));
EOF
