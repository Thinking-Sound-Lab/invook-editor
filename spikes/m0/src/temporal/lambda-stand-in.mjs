// SPDX-FileCopyrightText: 2026 Invook contributors
// SPDX-License-Identifier: Apache-2.0

import { existsSync, writeFileSync } from "node:fs";

const input = JSON.parse(process.argv[2]);
const frames = input.frames ?? 400;
const frameMs = input.frameMs ?? 15;
const checkEvery = input.checkEvery ?? 50;
let frame = 0;
while (frame < frames) {
  await new Promise((resolve) => setTimeout(resolve, frameMs));
  frame += 1;
  if (frame % checkEvery === 0 && input.markerPath && existsSync(input.markerPath)) {
    const body = JSON.stringify({ stopped: true, frame, reason: "marker" });
    if (input.statusPath) {
      writeFileSync(input.statusPath, body);
    }
    console.log(body);
    process.exit(0);
  }
}
const done = JSON.stringify({ stopped: false, frame });
if (input.statusPath) {
  writeFileSync(input.statusPath, done);
}
console.log(done);
